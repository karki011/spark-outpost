import { AgentInstallError } from './engine-types.ts';
import { sizeWords, type InstallLimits } from './limits.ts';

export type ArchiveFormat = 'gzip' | 'bzip2' | 'zip' | 'program';
export type EntryKind = 'file' | 'folder' | 'link';
export type UnpackLimits = Pick<InstallLimits, 'maxUnpackedBytes' | 'maxEntries'>;

const MACH_O = new Set(['cffaedfe', 'cefaedfe', 'cafebabe', 'cafebabf']);
const NAME_MAX = 1024;
const PART_MAX = 255;

export function archiveFormat(start: Buffer): ArchiveFormat | null {
  if (start.length >= 2 && start.toString('latin1', 0, 2) === '#!') return 'program';
  if (start.length < 4) return null;
  const magic = start.toString('hex', 0, 4);
  if (magic.startsWith('1f8b08')) return 'gzip';
  if (/^425a683[1-9]$/.test(magic)) return 'bzip2';
  if (magic === '504b0304') return 'zip';
  return MACH_O.has(magic) ? 'program' : null;
}

export function badArchive(): AgentInstallError {
  return new AgentInstallError(
    'bad_archive',
    'The download is damaged or in a format Spark can’t unpack. Try again later.',
  );
}

export function scanFailure(error: unknown): unknown {
  const damaged = error instanceof Error && 'code' in error && String(error.code).startsWith('Z_');
  return damaged ? badArchive() : error;
}

export function unsafeArchive(problem: string): AgentInstallError {
  return new AgentInstallError(
    'unsafe_archive',
    `The download ${problem}, so Spark didn’t install it.`,
  );
}

export function tooManyBytes(limit: number): AgentInstallError {
  return new AgentInstallError(
    'too_large',
    `The agent unpacks to more than ${sizeWords(limit)}, which is Spark’s limit.`,
  );
}

export function decodeName(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw unsafeArchive('has a file name Spark can’t read');
  }
}

function hasControl(text: string): boolean {
  return [...text].some((letter) => letter < ' ' || letter === '\x7f');
}

function partsOf(name: string): string[] {
  if (name === '' || name.length > NAME_MAX || hasControl(name)) {
    throw unsafeArchive('has a file name Spark can’t use');
  }
  if (name.startsWith('/')) throw unsafeArchive('has a file with an absolute path');
  const parts = name.split('/').filter((part) => part !== '' && part !== '.');
  if (parts.includes('..')) throw unsafeArchive('has a file outside its own folder');
  if (parts.some((part) => part.length > PART_MAX)) {
    throw unsafeArchive('has a file name Spark can’t use');
  }
  return parts;
}

function keyOf(parts: readonly string[]): string {
  return parts.join('/').normalize('NFD').toUpperCase().toLowerCase().normalize('NFD');
}

export function checkLinkTarget(folderDepth: number, target: string): void {
  if (target === '' || target.length > NAME_MAX || hasControl(target) || target.startsWith('/')) {
    throw unsafeArchive('has a link that points outside its own folder');
  }
  const parts = target.split('/').filter((part) => part !== '' && part !== '.');
  const firstName = parts.findIndex((part) => part !== '..');
  const climbs = firstName === -1 ? parts.length : firstName;
  if (climbs > folderDepth || parts.slice(climbs).includes('..')) {
    throw unsafeArchive('has a link that points outside its own folder');
  }
}

export class ArchiveListing {
  private readonly kinds = new Map<string, EntryKind>();
  private bytes = 0;
  private readonly limits: UnpackLimits;

  constructor(limits: UnpackLimits) {
    this.limits = limits;
  }

  kindOf(name: string): EntryKind | undefined {
    return this.kinds.get(keyOf(name.split('/')));
  }

  addFolder(name: string): void {
    const parts = partsOf(name);
    if (parts.length === 0) return;
    const key = this.enter(parts);
    const existing = this.kinds.get(key);
    if (existing && existing !== 'folder') throw unsafeArchive('lists the same file twice');
    this.set(key, 'folder');
  }

  addFile(name: string, bytes: number): void {
    this.bytes += bytes;
    if (this.bytes > this.limits.maxUnpackedBytes) {
      throw tooManyBytes(this.limits.maxUnpackedBytes);
    }
    this.addNew(name, 'file');
  }

  addLink(name: string, target: string): void {
    checkLinkTarget(partsOf(name).length - 1, target);
    this.addNew(name, 'link');
  }

  addHardLink(name: string, target: string): void {
    if (this.kinds.get(keyOf(partsOf(target))) !== 'file') {
      throw unsafeArchive('has a link to a file it doesn’t contain');
    }
    this.addNew(name, 'file');
  }

  private addNew(name: string, kind: EntryKind): void {
    const parts = partsOf(name);
    if (parts.length === 0) throw unsafeArchive('has a file name Spark can’t use');
    const key = this.enter(parts);
    if (this.kinds.has(key)) throw unsafeArchive('lists the same file twice');
    this.set(key, kind);
  }

  private enter(parts: readonly string[]): string {
    const key = keyOf(parts);
    for (let end = key.lastIndexOf('/'); end > 0; end = key.lastIndexOf('/', end - 1)) {
      const parent = key.slice(0, end);
      const kind = this.kinds.get(parent);
      if (kind === 'folder') break;
      if (kind) throw unsafeArchive('writes through a link or a file');
      this.set(parent, 'folder');
    }
    return key;
  }

  private set(key: string, kind: EntryKind): void {
    this.kinds.set(key, kind);
    if (this.kinds.size > this.limits.maxEntries) {
      throw new AgentInstallError(
        'too_large',
        `The agent has more than ${this.limits.maxEntries} files, which is Spark’s limit.`,
      );
    }
  }
}
