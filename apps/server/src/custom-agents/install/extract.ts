import type { Stats } from 'node:fs';
import {
  chmod,
  lstat,
  mkdir,
  open,
  readdir,
  readlink,
  realpath,
  rename,
  stat,
} from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import type { CommandResult, RunCommand } from '../../setup/command.ts';
import {
  archiveFormat,
  badArchive,
  checkLinkTarget,
  tooManyBytes,
  unsafeArchive,
  type ArchiveListing,
} from './archive-format.ts';
import { AgentInstallError } from './engine-types.ts';
import type { InstallLimits } from './limits.ts';
import { scanBzip2Tar, scanGzipTar } from './tar-scan.ts';
import { scanZip } from './zip-scan.ts';

const TAR_OPTIONS = [
  '--no-same-owner',
  '--no-same-permissions',
  '--no-xattrs',
  '--no-acls',
  '--no-fflags',
  '--no-mac-metadata',
];

export interface ExtractJob {
  file: string;
  folder: string;
  command: string;
  limits: InstallLimits;
  signal: AbortSignal;
  runCommand: RunCommand;
}

export function noSpace(): AgentInstallError {
  return new AgentInstallError(
    'no_space',
    'There isn’t enough disk space. Free some, then try again.',
  );
}

async function startOf(file: string): Promise<Buffer> {
  const handle = await open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(4), 0, 4, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

function checkUnpacked({ code, stderr, timedOut }: CommandResult): void {
  if (code === 0) return;
  if (/no space left|disk full/i.test(stderr)) {
    throw noSpace();
  }
  if (timedOut) {
    throw new AgentInstallError(
      'unexpected',
      'Unpacking took too long, so Spark stopped it. Try again.',
    );
  }
  throw badArchive();
}

function isInside(root: string, path: string): boolean {
  return path === root || path.startsWith(root + sep);
}

async function checkLink(root: string, name: string): Promise<void> {
  const path = join(root, name);
  checkLinkTarget(name.split('/').length - 1, await readlink(path));
  try {
    if (isInside(root, await realpath(path))) return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
  }
  throw unsafeArchive('has a link that points outside its own folder');
}

function kindOf(info: Stats): 'file' | 'folder' | 'link' | null {
  if (info.isSymbolicLink()) return 'link';
  if (info.isDirectory()) return 'folder';
  return info.isFile() ? 'file' : null;
}

export async function inspectUnpacked(
  folder: string,
  listing: Pick<ArchiveListing, 'kindOf'>,
  limits: Pick<InstallLimits, 'maxUnpackedBytes'>,
): Promise<void> {
  const root = await realpath(folder);
  const files = new Map<number, { path: string; info: Stats; names: number }>();
  const folders = [''];
  let bytes = 0;
  for (let at = folders.pop(); at !== undefined; at = folders.pop()) {
    await chmod(join(root, at), 0o755);
    for (const child of await readdir(join(root, at))) {
      const name = at ? `${at}/${child}` : child;
      const path = join(root, name);
      const info = await lstat(path);
      const kind = kindOf(info);
      if (!kind || listing.kindOf(name) !== kind) {
        throw unsafeArchive('unpacked to files it didn’t list');
      }
      if (kind === 'folder') folders.push(name);
      else if (kind === 'link') await checkLink(root, name);
      else {
        const seen = files.get(info.ino);
        if (seen) seen.names += 1;
        else {
          files.set(info.ino, { path, info, names: 1 });
          bytes += info.size;
        }
      }
    }
  }
  if (bytes > limits.maxUnpackedBytes) throw tooManyBytes(limits.maxUnpackedBytes);
  for (const { info, names } of files.values()) {
    if (info.nlink !== names) throw unsafeArchive('has a link to a file it doesn’t contain');
  }
  for (const { path, info } of files.values()) {
    await chmod(path, (info.mode & 0o111) === 0 ? 0o644 : 0o755);
  }
}

async function makeRunnable(folder: string, command: string): Promise<void> {
  const root = await realpath(folder);
  const missing = new AgentInstallError(
    'command_missing',
    'The download doesn’t contain the program the registry names, so Spark can’t start it.',
  );
  const program = await realpath(join(root, command)).catch(() => {
    throw missing;
  });
  if (!isInside(root, program)) {
    throw unsafeArchive('names a program outside its own folder');
  }
  const info = await stat(program);
  if (!info.isFile() || info.size === 0) throw missing;
  await chmod(program, 0o755);
}

async function unpack(format: 'gzip' | 'bzip2' | 'zip', job: ExtractJob): Promise<void> {
  const { file, folder, limits, signal, runCommand } = job;
  const scan = { gzip: scanGzipTar, bzip2: scanBzip2Tar, zip: scanZip }[format];
  const listing = await scan(file, limits, signal);
  signal.throwIfAborted();
  const result =
    format === 'zip'
      ? await runCommand('/usr/bin/unzip', ['-qq', '-o', file, '-d', folder], limits.unpackMs)
      : await runCommand(
          '/usr/bin/tar',
          ['-x', '-f', file, '-C', folder, ...TAR_OPTIONS],
          limits.unpackMs,
        );
  signal.throwIfAborted();
  checkUnpacked(result);
  await inspectUnpacked(folder, listing, limits);
}

export async function extractAgent(job: ExtractJob): Promise<void> {
  const format = archiveFormat(await startOf(job.file));
  if (!format) throw badArchive();
  await mkdir(job.folder, { mode: 0o755 });
  if (format === 'program') {
    const program = join(job.folder, job.command);
    await mkdir(dirname(program), { recursive: true });
    await rename(job.file, program);
  } else {
    await unpack(format, job);
  }
  job.signal.throwIfAborted();
  await makeRunnable(job.folder, job.command);
}
