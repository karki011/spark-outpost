import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import {
  ArchiveListing,
  badArchive,
  decodeName,
  scanFailure,
  tooManyBytes,
  unsafeArchive,
  type UnpackLimits,
} from './archive-format.ts';

const BLOCK = 512;
const ATTRIBUTES_MAX = 1024 * 1024;
const GLOBAL_REFUSED = /^(path|linkpath|size|GNU\.sparse\..*|SCHILY\.realsize|hdrcharset)$/;

class BlockReader {
  private readonly source: AsyncIterator<Buffer>;
  private readonly maxBytes: number;
  private held: Buffer = Buffer.alloc(0);
  private received = 0;

  constructor(source: AsyncIterable<Buffer>, maxBytes: number) {
    this.source = source[Symbol.asyncIterator]();
    this.maxBytes = maxBytes;
  }

  async next(): Promise<Buffer | null> {
    if (this.held.length > 0) {
      const chunk = this.held;
      this.held = Buffer.alloc(0);
      return chunk;
    }
    const { done, value } = await this.source.next();
    if (done) return null;
    this.received += value.length;
    if (this.received > this.maxBytes) throw tooManyBytes(this.maxBytes);
    return value;
  }

  async take(length: number): Promise<Buffer | null> {
    const parts: Buffer[] = [];
    let missing = length;
    while (missing > 0) {
      const chunk = await this.next();
      if (!chunk) {
        if (missing === length) return null;
        throw badArchive();
      }
      parts.push(chunk.subarray(0, missing));
      this.held = chunk.subarray(missing);
      missing -= Math.min(missing, chunk.length);
    }
    return parts.length === 1 ? parts[0]! : Buffer.concat(parts);
  }

  async skip(length: number): Promise<void> {
    let missing = length;
    while (missing > 0) {
      const chunk = await this.next();
      if (!chunk) throw badArchive();
      this.held = chunk.subarray(missing);
      missing -= Math.min(missing, chunk.length);
    }
  }
}

function field(header: Buffer, start: number, length: number): Buffer {
  const bytes = header.subarray(start, start + length);
  const end = bytes.indexOf(0);
  return end === -1 ? bytes : bytes.subarray(0, end);
}

function numberField(header: Buffer, start: number, length: number): number {
  const bytes = header.subarray(start, start + length);
  if (bytes[0]! & 0x80) {
    if (bytes[0] !== 0x80) throw badArchive();
    const value = Number(BigInt(`0x${bytes.subarray(1).toString('hex')}`));
    if (!Number.isSafeInteger(value)) throw badArchive();
    return value;
  }
  const text = bytes.toString('latin1').replace(/^[ ]+|[ \0]+$/g, '');
  if (text === '') return 0;
  if (!/^[0-7]+$/.test(text)) throw badArchive();
  return Number.parseInt(text, 8);
}

function decimal(text: string): number {
  if (!/^\d{1,15}$/.test(text)) throw badArchive();
  return Number(text);
}

function checkHeader(header: Buffer): void {
  let sum = 8 * 0x20;
  for (let at = 0; at < BLOCK; at += 1) if (at < 148 || at >= 156) sum += header[at]!;
  if (numberField(header, 148, 8) !== sum) throw badArchive();
}

function attributesOf(body: Buffer): Map<string, string> {
  const attributes = new Map<string, string>();
  let at = 0;
  while (at < body.length && body[at] !== 0) {
    const space = body.indexOf(0x20, at);
    if (space === -1) throw badArchive();
    const length = decimal(body.toString('latin1', at, space));
    const end = at + length;
    const equals = body.indexOf(0x3d, space);
    if (end > body.length || equals === -1 || equals >= end || body[end - 1] !== 0x0a) {
      throw badArchive();
    }
    const key = body.toString('latin1', space + 1, equals);
    if (/^(path|linkpath|GNU\.sparse\.name)$/.test(key)) {
      if (attributes.has(key)) throw badArchive();
      attributes.set(key, decodeName(body.subarray(equals + 1, end - 1)));
    } else {
      attributes.set(key, body.toString('latin1', equals + 1, end - 1));
    }
    at = end;
  }
  return attributes;
}

interface Extras {
  attributes: Map<string, string>;
  longName: string | null;
  longTarget: string | null;
}

const noExtras = (): Extras => ({ attributes: new Map(), longName: null, longTarget: null });

function oneOf(...names: (string | null | undefined)[]): string | null {
  const given = names.filter((name) => name !== null && name !== undefined);
  if (given.length > 1) throw badArchive();
  return given[0] ?? null;
}

function headerName(header: Buffer): string {
  const name = decodeName(field(header, 0, 100));
  const posix = header.toString('latin1', 257, 263) === 'ustar\0';
  const prefix = posix ? decodeName(field(header, 345, 155)) : '';
  return prefix ? `${prefix}/${name}` : name;
}

async function skipBody(reader: BlockReader, size: number): Promise<void> {
  await reader.skip(Math.ceil(size / BLOCK) * BLOCK);
}

async function readBody(reader: BlockReader, size: number): Promise<Buffer> {
  if (size === 0 || size > ATTRIBUTES_MAX) throw badArchive();
  const body = await reader.take(Math.ceil(size / BLOCK) * BLOCK);
  if (!body) throw badArchive();
  return body.subarray(0, size);
}

async function readExtra(
  type: string,
  reader: BlockReader,
  size: number,
  extras: Extras,
): Promise<void> {
  const body = await readBody(reader, size);
  if (type === 'g') {
    if ([...attributesOf(body).keys()].some((key) => GLOBAL_REFUSED.test(key))) throw badArchive();
    return;
  }
  if (type === 'x') {
    if (extras.attributes.size > 0) throw badArchive();
    extras.attributes = attributesOf(body);
    return;
  }
  const text = decodeName(field(body, 0, body.length));
  if (type === 'L') extras.longName = oneOf(extras.longName, text);
  else extras.longTarget = oneOf(extras.longTarget, text);
}

async function addEntry(
  listing: ArchiveListing,
  reader: BlockReader,
  header: Buffer,
  extras: Extras,
): Promise<void> {
  const { attributes, longName, longTarget } = extras;
  const type = String.fromCharCode(header[156]!);
  const paxSize = attributes.get('size');
  const stored = paxSize === undefined ? numberField(header, 124, 12) : decimal(paxSize);
  const plainName = oneOf(attributes.get('path'), longName) ?? headerName(header);
  const name = attributes.get('GNU.sparse.name') ?? plainName;
  const target =
    oneOf(attributes.get('linkpath'), longTarget) ?? decodeName(field(header, 157, 100));

  if (type === '0' || type === '\0') {
    if (name.endsWith('/')) {
      if (stored !== 0) throw badArchive();
      return listing.addFolder(name);
    }
    const claimed = ['GNU.sparse.realsize', 'GNU.sparse.size', 'SCHILY.realsize'].map((key) =>
      decimal(attributes.get(key) ?? '0'),
    );
    listing.addFile(name, Math.max(stored, ...claimed));
    return skipBody(reader, stored);
  }
  if (type !== '1' && type !== '2' && type !== '5') {
    throw unsafeArchive('has a device or another kind of file an agent doesn’t need');
  }
  if (stored !== 0) throw badArchive();
  if (type === '5') listing.addFolder(name);
  else if (type === '2') listing.addLink(name, target);
  else listing.addHardLink(name, target);
}

async function onlyZeros(reader: BlockReader): Promise<void> {
  for (let chunk = await reader.next(); chunk; chunk = await reader.next()) {
    if (chunk.some((byte) => byte !== 0)) throw badArchive();
  }
}

export async function scanTar(
  source: AsyncIterable<Buffer>,
  limits: UnpackLimits,
): Promise<ArchiveListing> {
  const listing = new ArchiveListing(limits);
  const reader = new BlockReader(source, limits.maxUnpackedBytes);
  let extras = noExtras();
  let entries = 0;
  for (let header = await reader.take(BLOCK); header; header = await reader.take(BLOCK)) {
    if (header.every((byte) => byte === 0)) {
      await onlyZeros(reader);
      break;
    }
    checkHeader(header);
    const type = String.fromCharCode(header[156]!);
    if (['x', 'g', 'L', 'K'].includes(type)) {
      await readExtra(type, reader, numberField(header, 124, 12), extras);
      continue;
    }
    await addEntry(listing, reader, header, extras);
    extras = noExtras();
    entries += 1;
  }
  if (entries === 0 || extras.attributes.size > 0 || extras.longName || extras.longTarget) {
    throw badArchive();
  }
  return listing;
}

export async function scanGzipTar(
  file: string,
  limits: UnpackLimits,
  signal: AbortSignal,
): Promise<ArchiveListing> {
  try {
    return await pipeline(
      createReadStream(file, { highWaterMark: 1024 * 1024 }),
      createGunzip({ chunkSize: 256 * 1024 }),
      (source: AsyncIterable<Buffer>) => scanTar(source, limits),
      { signal },
    );
  } catch (error) {
    throw scanFailure(error);
  }
}

export async function scanBzip2Tar(
  file: string,
  limits: UnpackLimits,
  signal: AbortSignal,
): Promise<ArchiveListing> {
  const child = spawn('/usr/bin/bzip2', ['-dc', file], { stdio: ['ignore', 'pipe', 'ignore'] });
  const closed = once(child, 'close') as Promise<[number | null]>;
  closed.catch(() => {});
  try {
    const listing = await pipeline(
      child.stdout as Readable,
      (source: AsyncIterable<Buffer>) => scanTar(source, limits),
      { signal },
    );
    const [code] = await closed;
    if (code !== 0) throw badArchive();
    return listing;
  } finally {
    child.kill('SIGKILL');
  }
}
