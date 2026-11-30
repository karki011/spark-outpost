import { closeSync, openSync, readSync } from 'node:fs';
import path from 'node:path';
import {
  cliDeps,
  envValue,
  findOnPath,
  shimTarget,
  type CliDeps,
} from '../terminal/windows-cli.ts';

const win = path.win32;
const BATCH = /\.(cmd|bat)$/i;
const EXECUTABLE = /\.exe$/i;

export interface WindowsLocateDeps extends CliDeps {
  isProgram(file: string): boolean;
}

function startsWithMz(file: string): boolean {
  let fd: number | null = null;
  try {
    fd = openSync(file, 'r');
    const header = Buffer.alloc(2);
    return readSync(fd, header, 0, 2, 0) === 2 && header.toString('latin1') === 'MZ';
  } catch {
    return false;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

export function windowsLocateDeps(env: Record<string, string | undefined> = process.env) {
  return { ...cliDeps(env), isProgram: startsWithMz } satisfies WindowsLocateDeps;
}

export function knownInstalls(cli: string, env: CliDeps['env']): string[] {
  const home = envValue(env, 'USERPROFILE')?.trim();
  const appData = envValue(env, 'APPDATA')?.trim();
  return [
    ...(home ? [win.join(home, '.local', 'bin', `${cli}.exe`)] : []),
    ...(appData ? [win.join(appData, 'npm', `${cli}.cmd`)] : []),
  ];
}

function usable(file: string, deps: WindowsLocateDeps): string | null {
  if (!deps.exists(file)) return null;
  if (EXECUTABLE.test(file)) return deps.isProgram(file) ? file : null;
  if (!BATCH.test(file)) return null;
  const text = deps.read(file);
  const target = text ? shimTarget(text, file) : null;
  if (!target || !EXECUTABLE.test(target)) return file;
  if (!deps.exists(target)) return null;
  return deps.isProgram(target) ? target : null;
}

export function locateWindowsCli(cli: string, deps: WindowsLocateDeps): string | null {
  const onPath = findOnPath(cli, deps);
  const candidates = [...(onPath ? [onPath] : []), ...knownInstalls(cli, deps.env)];
  for (const candidate of candidates) {
    const found = usable(candidate, deps);
    if (found) return found;
  }
  return null;
}
