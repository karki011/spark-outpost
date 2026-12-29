import { execFile } from 'node:child_process';
import type { Dirent } from 'node:fs';
import { glob, lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import {
  gatePaths as path,
  gateRelative,
  isWindowsPath,
  nativeOrNull,
  toGatePath,
  toNativePath,
} from './gate-path.ts';
import { promisify } from 'node:util';
import { PROJECT_READ_MAX_BYTES } from '../projects/path-policy.ts';

const run = promisify(execFile);

export interface ScriptFile {
  text: string | null;
  committed: boolean;
}

export interface FileLister {
  resolved?: (target: string) => string | null;
  glob: (pattern: string, cwd: string) => string[] | null;
  walk: (target: string) => string[] | null;
  script: (target: string) => ScriptFile | null;
  hidden?: (target: string, below: boolean) => boolean | null;
  tree?: (target: string) => string[] | null;
}

export interface FileSource {
  resolved?: (target: string) => Promise<string | null>;
  glob: (pattern: string, cwd: string) => Promise<string[] | null>;
  walk: (target: string) => Promise<string[] | null>;
  script: (target: string) => Promise<ScriptFile | null>;
  hidden?: (target: string, below: boolean) => Promise<boolean | null>;
  tree?: (target: string) => Promise<string[] | null>;
}

function unlisted(): never {
  throw new Error('This approval decision has no file source');
}

export const NO_FILES: FileLister = { glob: unlisted, walk: unlisted, script: unlisted };

const MAX_ENTRIES = 20_000;
const GIT_TIMEOUT_MS = 5_000;
const SKIPPED_DIRS = new Set(['node_modules', '.git']);

async function isDirectory(target: string): Promise<boolean | null> {
  const native = nativeOrNull(target);
  if (native === null) return null;
  try {
    return (await stat(native)).isDirectory();
  } catch {
    return null;
  }
}

async function entriesOf(dir: string) {
  const native = nativeOrNull(dir);
  if (native === null) return [];
  try {
    return await readdir(native, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function walkTree(root: string): Promise<string[] | null> {
  const files: string[] = [];
  const pending = [root];
  while (pending.length > 0) {
    const dir = pending.pop()!;
    for (const entry of await entriesOf(dir)) {
      if (files.length >= MAX_ENTRIES) return null;
      const full = `${dir.replace(/\/+$/, '')}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) pending.push(full);
      } else files.push(full);
    }
  }
  return files;
}

async function committedUnchanged(file: string): Promise<boolean> {
  try {
    const { stdout } = await run(
      'git',
      ['status', '--porcelain', '--ignored', '--untracked-files=all', '--', path.basename(file)],
      { cwd: toNativePath(path.dirname(file)), encoding: 'utf8', timeout: GIT_TIMEOUT_MS },
    );
    return stdout.trim() === '';
  } catch {
    return false;
  }
}

async function readScript(target: string): Promise<ScriptFile | null> {
  const written = nativeOrNull(target);
  if (written === null) return null;
  try {
    const native = await realpath(written);
    const real = toGatePath(native);
    const stats = await stat(native);
    if (!stats.isFile()) return null;
    const text = stats.size > PROJECT_READ_MAX_BYTES ? null : await readFile(native, 'utf8');
    return { text, committed: await committedUnchanged(real) };
  } catch {
    return null;
  }
}

function nativePattern(pattern: string): string {
  if (!path.isAbsolute(pattern)) return pattern;
  return gateRelative(toNativePath(pattern));
}

function gateMatch(match: string): string {
  return isWindowsPath(match) ? toGatePath(match) : gateRelative(match);
}

async function globFiles(pattern: string, cwd: string): Promise<string[] | null> {
  const nativeCwd = nativeOrNull(cwd);
  if (nativeCwd === null) return null;
  try {
    const found: string[] = [];
    const matches = glob(nativePattern(pattern), {
      cwd: nativeCwd,
      exclude: (name) => SKIPPED_DIRS.has(path.basename(String(name))),
    });
    for await (const match of matches) {
      if (found.length >= MAX_ENTRIES) return null;
      found.push(path.resolve(cwd, gateMatch(match)));
    }
    return found;
  } catch {
    return null;
  }
}

function hidesFiles(name: string, symbolic: boolean): boolean {
  return symbolic || SKIPPED_DIRS.has(name.toLowerCase());
}

async function readableEntries(dir: string) {
  const native = nativeOrNull(dir);
  if (native === null) return null;
  try {
    return await readdir(native, { withFileTypes: true });
  } catch {
    return null;
  }
}

async function everyEntryBelow(dir: string, stopAt: (entry: Dirent) => boolean) {
  const found: string[] = [];
  const pending = [dir];
  while (pending.length > 0) {
    const next = pending.pop()!;
    const entries = await readableEntries(next);
    if (entries === null) return null;
    for (const entry of entries) {
      const full = `${next.replace(/\/+$/, '')}/${entry.name}`;
      found.push(full);
      if (found.length > MAX_ENTRIES || stopAt(entry)) return { found, stopped: true };
      if (entry.isDirectory()) pending.push(full);
    }
  }
  return { found, stopped: false };
}

async function lstatOrMissing(target: string) {
  const native = nativeOrNull(target);
  if (native === null) return null;
  try {
    return await lstat(native);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : null;
  }
}

async function hiddenAt(target: string, below: boolean): Promise<boolean | null> {
  const stats = await lstatOrMissing(target);
  if (stats === null) return null;
  if (stats === 'missing') return false;
  if (hidesFiles(path.basename(target), stats.isSymbolicLink())) return true;
  if (!below || !stats.isDirectory()) return false;
  const walked = await everyEntryBelow(target, (entry) =>
    hidesFiles(entry.name, entry.isSymbolicLink()),
  );
  return walked === null || walked.found.length > MAX_ENTRIES ? null : walked.stopped;
}

async function treeAt(target: string): Promise<string[] | null> {
  const stats = await lstatOrMissing(target);
  if (stats === null) return null;
  if (stats === 'missing') return [];
  if (!stats.isDirectory()) return [target];
  const walked = await everyEntryBelow(target, () => false);
  return walked === null || walked.stopped ? null : walked.found;
}

export const diskFiles: FileSource = {
  resolved: async (target) => {
    const native = nativeOrNull(target);
    if (!native) return null;
    try {
      return toGatePath(await realpath(native));
    } catch {
      return null;
    }
  },
  glob: globFiles,
  walk: async (target) => {
    if (nativeOrNull(target) === null) return null;
    const directory = await isDirectory(target);
    if (directory === null) return [];
    return directory ? walkTree(target) : [target];
  },
  script: readScript,
  hidden: hiddenAt,
  tree: treeAt,
};
