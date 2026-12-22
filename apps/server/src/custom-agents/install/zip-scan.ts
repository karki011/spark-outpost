import { open, type FileHandle } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createInflateRaw } from 'node:zlib';
import {
  ArchiveListing,
  badArchive,
  decodeName,
  scanFailure,
  tooManyBytes,
  unsafeArchive,
  type UnpackLimits,
} from './archive-format.ts';

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END_BYTES = 22;
const COMMENT_MAX = 65_535;
const CENTRAL_BYTES = 46;
const LOCAL_BYTES = 30;
const DIRECTORY_MAX = 32 * 1024 * 1024;
const LINK_MAX = 4096;
const READ_BYTES = 256 * 1024;
const UNICODE_PATH = 0x7075;
const ZIP64 = 0x0001;
const ENCRYPTED = 0x2041;
const SIZES_FOLLOW = 0x0008;
const UTF8_NAMES = 0x0800;
const FLAGS_COMPARED = ENCRYPTED | SIZES_FOLLOW | UTF8_NAMES;

const TYPE_MASK = 0o170000;
const TYPES = new Map<number, 'file' | 'folder' | 'link'>([
  [0o100000, 'file'],
  [0o040000, 'folder'],
  [0o120000, 'link'],
]);

interface ZipEntry {
  name: string;
  rawName: Buffer;
  kind: 'file' | 'folder' | 'link';
  flags: number;
  method: number;
  packed: number;
  unpacked: number;
  offset: number;
}

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let filled = 0;
  while (filled < length) {
    const { bytesRead } = await handle.read(buffer, filled, length - filled, position + filled);
    if (bytesRead === 0) throw badArchive();
    filled += bytesRead;
  }
  return buffer;
}

async function* readRange(handle: FileHandle, start: number, length: number) {
  for (let at = 0; at < length; at += READ_BYTES) {
    yield await readAt(handle, start + at, Math.min(READ_BYTES, length - at));
  }
}

function checkExtra(extra: Buffer, rawName: Buffer): void {
  let at = 0;
  while (at + 4 <= extra.length) {
    const id = extra.readUInt16LE(at);
    const end = at + 4 + extra.readUInt16LE(at + 2);
    if (end > extra.length || id === ZIP64) throw badArchive();
    if (id === UNICODE_PATH && !extra.subarray(at + 9, end).equals(rawName)) throw badArchive();
    at = end;
  }
}

function entryKind(name: string, attributes: number): ZipEntry['kind'] {
  const type = (attributes >>> 16) & TYPE_MASK;
  const isFolder = name.endsWith('/');
  const kind = type === 0 ? (isFolder ? 'folder' : 'file') : TYPES.get(type);
  if (!kind) {
    throw unsafeArchive('has a device or another kind of file an agent doesn’t need');
  }
  if ((kind === 'folder') !== isFolder) throw badArchive();
  return kind;
}

function entryName(rawName: Buffer): string {
  const name = decodeName(rawName);
  if (name.includes('\\') || /;\d*$/.test(name)) {
    throw unsafeArchive('has a file name Spark can’t use');
  }
  return name;
}

interface Directory {
  offset: number;
  size: number;
  count: number;
}

async function findDirectory(handle: FileHandle, fileSize: number): Promise<Directory> {
  if (fileSize < END_BYTES) throw badArchive();
  const tailStart = Math.max(0, fileSize - END_BYTES - COMMENT_MAX);
  const tail = await readAt(handle, tailStart, fileSize - tailStart);
  const signature = Buffer.alloc(4);
  signature.writeUInt32LE(END);
  const at = tail.lastIndexOf(signature);
  if (at === -1 || at + END_BYTES > tail.length) throw badArchive();
  const end = tail.subarray(at);
  const count = end.readUInt16LE(10);
  const size = end.readUInt32LE(12);
  const offset = end.readUInt32LE(16);
  const whole =
    end.readUInt32LE(4) === 0 &&
    end.readUInt16LE(8) === count &&
    end.length === END_BYTES + end.readUInt16LE(20) &&
    offset + size === tailStart + at;
  if (!whole || count === 0 || size > DIRECTORY_MAX) throw badArchive();
  return { offset, size, count };
}

function parseDirectory(bytes: Buffer, count: number): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let at = 0;
  while (at < bytes.length) {
    if (at + CENTRAL_BYTES > bytes.length || bytes.readUInt32LE(at) !== CENTRAL) throw badArchive();
    const nameEnd = at + CENTRAL_BYTES + bytes.readUInt16LE(at + 28);
    const extraEnd = nameEnd + bytes.readUInt16LE(at + 30);
    const next = extraEnd + bytes.readUInt16LE(at + 32);
    if (next > bytes.length || bytes.readUInt16LE(at + 34) !== 0) throw badArchive();
    const rawName = bytes.subarray(at + CENTRAL_BYTES, nameEnd);
    checkExtra(bytes.subarray(nameEnd, extraEnd), rawName);
    const name = entryName(rawName);
    entries.push({
      name,
      rawName,
      kind: entryKind(name, bytes.readUInt32LE(at + 38)),
      flags: bytes.readUInt16LE(at + 8),
      method: bytes.readUInt16LE(at + 10),
      packed: bytes.readUInt32LE(at + 20),
      unpacked: bytes.readUInt32LE(at + 24),
      offset: bytes.readUInt32LE(at + 42),
    });
    at = next;
  }
  if (entries.length !== count) throw badArchive();
  return entries;
}

async function dataStart(handle: FileHandle, entry: ZipEntry): Promise<number> {
  const header = await readAt(handle, entry.offset, LOCAL_BYTES);
  const nameLength = header.readUInt16LE(26);
  const extraLength = header.readUInt16LE(28);
  const rest = await readAt(handle, entry.offset + LOCAL_BYTES, nameLength + extraLength);
  const follow = (entry.flags & SIZES_FOLLOW) !== 0;
  const sizeAgrees = (listed: number, central: number) =>
    listed === central || (follow && listed === 0);
  const agrees =
    header.readUInt32LE(0) === LOCAL &&
    (header.readUInt16LE(6) & FLAGS_COMPARED) === (entry.flags & FLAGS_COMPARED) &&
    header.readUInt16LE(8) === entry.method &&
    rest.subarray(0, nameLength).equals(entry.rawName) &&
    sizeAgrees(header.readUInt32LE(18), entry.packed) &&
    sizeAgrees(header.readUInt32LE(22), entry.unpacked);
  if (!agrees) throw badArchive();
  checkExtra(rest.subarray(nameLength), entry.rawName);
  return entry.offset + LOCAL_BYTES + nameLength + extraLength;
}

async function unpackedStart(
  handle: FileHandle,
  entry: ZipEntry,
  start: number,
  signal: AbortSignal,
): Promise<Buffer> {
  const kept: Buffer[] = [];
  let total = 0;
  const measure = async (source: AsyncIterable<Buffer>) => {
    for await (const chunk of source) {
      if (total < LINK_MAX) kept.push(chunk.subarray(0, LINK_MAX - total));
      total += chunk.length;
      if (total > entry.unpacked) throw badArchive();
    }
  };
  const packed = Readable.from(readRange(handle, start, entry.packed));
  if (entry.method === 0) await pipeline(packed, measure, { signal });
  else await pipeline(packed, createInflateRaw({ chunkSize: READ_BYTES }), measure, { signal });
  if (total !== entry.unpacked) throw badArchive();
  return Buffer.concat(kept);
}

async function checkEntry(
  handle: FileHandle,
  listing: ArchiveListing,
  entry: ZipEntry,
  limit: number,
  signal: AbortSignal,
): Promise<void> {
  if ((entry.flags & ENCRYPTED) !== 0 || (entry.method !== 0 && entry.method !== 8)) {
    throw badArchive();
  }
  const start = await dataStart(handle, entry);
  if (start + entry.packed > limit) throw badArchive();
  if (entry.kind === 'folder') {
    if (entry.unpacked !== 0) throw badArchive();
    listing.addFolder(entry.name);
    return;
  }
  if (entry.kind === 'link' && entry.unpacked > LINK_MAX) throw badArchive();
  if (entry.kind === 'file') listing.addFile(entry.name, entry.unpacked);
  const content = await unpackedStart(handle, entry, start, signal);
  if (entry.kind === 'link') listing.addLink(entry.name, decodeName(content));
}

export async function scanZip(
  file: string,
  limits: UnpackLimits,
  signal: AbortSignal,
): Promise<ArchiveListing> {
  const handle = await open(file, 'r');
  try {
    const directory = await findDirectory(handle, (await handle.stat()).size);
    const bytes = await readAt(handle, directory.offset, directory.size);
    const entries = parseDirectory(bytes, directory.count).sort((a, b) => a.offset - b.offset);
    const claimed = entries.reduce((sum, entry) => sum + entry.unpacked, 0);
    if (claimed > limits.maxUnpackedBytes) throw tooManyBytes(limits.maxUnpackedBytes);
    const listing = new ArchiveListing(limits);
    for (const [index, entry] of entries.entries()) {
      signal.throwIfAborted();
      const limit = entries[index + 1]?.offset ?? directory.offset;
      await checkEntry(handle, listing, entry, limit, signal);
    }
    return listing;
  } catch (error) {
    throw scanFailure(error);
  } finally {
    await handle.close();
  }
}
