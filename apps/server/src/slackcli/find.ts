import { constants } from 'node:fs';
import { agentLauncher } from './launcher.ts';
import { access, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const NAMES = process.platform === 'win32' ? ['slackcli.exe', 'slackcli'] : ['slackcli'];
const RECHECK_MS = 60_000;

export interface FindSlackcliDeps {
  managedDir: string | null;
  pathVariable: string;
  home: string;
  runnable: (file: string) => Promise<boolean>;
}

async function runnable(file: string): Promise<boolean> {
  try {
    await access(file, constants.X_OK);
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

export function slackcliDirs(
  pathVariable: string,
  home: string,
  managedDir: string | null = null,
): string[] {
  const listed = pathVariable.split(path.delimiter).filter(Boolean);
  const usual = ['/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.local', 'bin')];
  return [...new Set([...(managedDir ? [managedDir] : []), ...listed, ...usual])];
}

export async function findSlackcli(deps: FindSlackcliDeps): Promise<string | null> {
  for (const dir of slackcliDirs(deps.pathVariable, deps.home, deps.managedDir)) {
    for (const name of NAMES) {
      const file = path.join(dir, name);
      if (await deps.runnable(file)) return file;
    }
  }
  return null;
}

export type SlackcliFinder = () => Promise<string | null>;

export function findInstalledSlackcli(managedDir: string | null): Promise<string | null> {
  return findSlackcli({
    managedDir,
    pathVariable: process.env.PATH ?? '',
    home: homedir(),
    runnable,
  }).catch(() => null);
}

export function slackcliFinder(
  managedDir: string | null,
  now: () => number = Date.now,
): SlackcliFinder {
  let found: { at: number; file: Promise<string | null> } | null = null;
  return () => {
    if (!found || now() - found.at >= RECHECK_MS) {
      found = {
        at: now(),
        file: findInstalledSlackcli(managedDir).then((file) => file && agentLauncher(file)),
      };
    }
    return found.file;
  };
}
