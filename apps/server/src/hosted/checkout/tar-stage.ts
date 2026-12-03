import { copyFile, lstat, mkdir, open, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BLOCK,
  BlockReader,
  StageRefusedError,
  isZeroBlock,
  padded,
  parseHeader,
  parsePax,
  type TarHeader,
} from './tar-blocks.ts';

const PATH_MAX_BYTES = 4096;
const PIECE_BYTES = 1024 * 1024;
const SPECIAL_TYPES = new Set(['3', '4', '6']);
const FILE_TYPES = new Set(['0', '\0', '7']);
const GIT_PART = /^(?:\.git|git~\d+)$/i;
const SKIPPED_PART = 'node_modules';

export interface StageLimits {
  fileBytes: number;
  totalBytes: number;
  entries: number;
}

export const SNAPSHOT_LIMITS: StageLimits = {
  fileBytes: 1024 * 1024 * 1024,
  totalBytes: 8 * 1024 * 1024 * 1024,
  entries: 500_000,
};

export type SkipReason =
  'git folder' | 'outside the checkout' | 'inside a link' | 'special file' | 'listed twice';

export interface StageReport {
  files: number;
  bytes: number;
  skipped: { path: string; reason: SkipReason }[];
}

type Kind = 'dir' | 'file' | 'link';
type Placed = { path: string } | { skip: SkipReason | null };

export function shownPath(path: string): string {
  const visible = [...path].map((char) => {
    const code = char.charCodeAt(0);
    return code < 32 || code === 127 ? '?' : char;
  });
  return visible.join('').slice(0, 200);
}

export function stagePath(raw: string): Placed {
  let path = raw.replace(/\/+$/, '');
  while (path.startsWith('./')) path = path.slice(2);
  if (path === '' || path === '.') return { skip: null };
  if (path.startsWith('/') || path.includes('\0')) return { skip: 'outside the checkout' };
  if (Buffer.byteLength(path) > PATH_MAX_BYTES) return { skip: 'outside the checkout' };
  const parts = path.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..')) {
    return { skip: 'outside the checkout' };
  }
  if (parts.some((part) => GIT_PART.test(part))) return { skip: 'git folder' };
  if (parts.includes(SKIPPED_PART)) return { skip: null };
  return { path };
}

class Stage {
  readonly kinds = new Map<string, Kind>();
  readonly report: StageReport = { files: 0, bytes: 0, skipped: [] };
  private entries = 0;

  constructor(
    readonly root: string,
    readonly limits: StageLimits,
  ) {}

  count(): void {
    this.entries += 1;
    if (this.entries > this.limits.entries) {
      throw new StageRefusedError('The checkout has too many files to save.');
    }
  }

  skip(path: string, reason: SkipReason | null): void {
    if (reason) this.report.skipped.push({ path: shownPath(path), reason });
  }

  async parentsReady(path: string): Promise<boolean> {
    const parts = path.split('/');
    let prefix = '';
    for (const part of parts.slice(0, -1)) {
      prefix = prefix ? `${prefix}/${part}` : part;
      const kind = this.kinds.get(prefix);
      if (kind === undefined) {
        await mkdir(join(this.root, prefix));
        this.kinds.set(prefix, 'dir');
      } else if (kind !== 'dir') {
        return false;
      }
    }
    return true;
  }

  addBytes(path: string, size: number): void {
    if (size > this.limits.fileBytes) {
      throw new StageRefusedError(`${shownPath(path)} is too large to save.`);
    }
    this.report.bytes += size;
    if (this.report.bytes > this.limits.totalBytes) {
      throw new StageRefusedError('The checkout is too large to save.');
    }
  }
}

async function skipData(reader: BlockReader, size: number): Promise<void> {
  let left = padded(size);
  while (left > 0) {
    const piece = Math.min(left, PIECE_BYTES);
    await reader.take(piece);
    left -= piece;
  }
}

async function writeFile(stage: Stage, reader: BlockReader, path: string, header: TarHeader) {
  stage.addBytes(path, header.size);
  const mode = header.mode & 0o111 ? 0o755 : 0o644;
  const file = await open(join(stage.root, path), 'wx', mode);
  try {
    let left = header.size;
    while (left > 0) {
      const piece = await reader.take(Math.min(left, PIECE_BYTES));
      await file.write(piece);
      left -= piece.length;
    }
  } finally {
    await file.close();
  }
  await reader.take(padded(header.size) - header.size);
  stage.kinds.set(path, 'file');
  stage.report.files += 1;
}

async function placeEntry(stage: Stage, reader: BlockReader, header: TarHeader): Promise<void> {
  const placed = stagePath(header.name);
  const isFile = FILE_TYPES.has(header.type);
  if ('skip' in placed || SPECIAL_TYPES.has(header.type)) {
    const reason = 'skip' in placed ? placed.skip : 'special file';
    stage.skip(header.name, reason);
    return skipData(reader, isFile ? header.size : 0);
  }
  const { path } = placed;
  if (!(await stage.parentsReady(path))) {
    stage.skip(path, 'inside a link');
    return skipData(reader, isFile ? header.size : 0);
  }
  if (header.type === '5') {
    const known = stage.kinds.get(path);
    if (known === undefined) {
      await mkdir(join(stage.root, path));
      stage.kinds.set(path, 'dir');
    } else if (known !== 'dir') {
      stage.skip(path, 'listed twice');
    }
    return;
  }
  if (stage.kinds.has(path)) {
    stage.skip(path, 'listed twice');
    return skipData(reader, isFile ? header.size : 0);
  }
  if (isFile) return writeFile(stage, reader, path, header);
  if (header.type === '2') return placeLink(stage, path, header.linkName);
  if (header.type === '1') return placeHardLink(stage, path, header.linkName);
  throw new StageRefusedError('The checkout archive has an entry Spark does not read.');
}

async function placeLink(stage: Stage, path: string, target: string): Promise<void> {
  if (target === '' || target.includes('\0') || Buffer.byteLength(target) > PATH_MAX_BYTES) {
    stage.skip(path, 'special file');
    return;
  }
  await symlink(target, join(stage.root, path));
  stage.kinds.set(path, 'link');
}

async function placeHardLink(stage: Stage, path: string, target: string): Promise<void> {
  const source = stagePath(target);
  if ('skip' in source || stage.kinds.get(source.path) !== 'file') {
    stage.skip(path, 'special file');
    return;
  }
  const from = join(stage.root, source.path);
  stage.addBytes(path, (await lstat(from)).size);
  await copyFile(from, join(stage.root, path));
  stage.kinds.set(path, 'file');
  stage.report.files += 1;
}

function withPax(header: TarHeader, pax: Map<string, string> | null): TarHeader {
  if (!pax) return header;
  const size = pax.get('size');
  if (size !== undefined && !/^\d{1,16}$/.test(size)) {
    throw new StageRefusedError('The checkout archive has a bad size.');
  }
  return {
    ...header,
    name: pax.get('path') ?? header.name,
    linkName: pax.get('linkpath') ?? header.linkName,
    size: size === undefined ? header.size : Number(size),
  };
}

export async function extractTar(
  source: AsyncIterable<Buffer>,
  root: string,
  limits: StageLimits = SNAPSHOT_LIMITS,
): Promise<StageReport> {
  const reader = new BlockReader(source);
  const stage = new Stage(root, limits);
  let pax: Map<string, string> | null = null;
  for (;;) {
    const block = await reader.takeOrEnd(BLOCK);
    if (!block || isZeroBlock(block)) return stage.report;
    stage.count();
    const header = parseHeader(block);
    if (header.type === 'x' || header.type === 'g') {
      const data = await reader.take(padded(header.size));
      if (header.type === 'x') pax = parsePax(data.subarray(0, header.size));
      continue;
    }
    await placeEntry(stage, reader, withPax(header, pax));
    pax = null;
  }
}
