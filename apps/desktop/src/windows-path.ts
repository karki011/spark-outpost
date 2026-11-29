import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const REG_TIMEOUT_MS = 5_000;
const USER_KEY = 'HKCU\\Environment';
const MACHINE_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment';
const VALUE_LINE = /^\s*Path\s+REG(?:_EXPAND)?_SZ\s+(.*)$/im;

export type RegistryReader = (key: string) => Promise<string | null>;

const execFileAsync = promisify(execFile);

function regExe(env: NodeJS.ProcessEnv): string {
  return path.win32.join(env.SystemRoot?.trim() || 'C:\\Windows', 'System32', 'reg.exe');
}

export function registryReader(env: NodeJS.ProcessEnv = process.env): RegistryReader {
  return async (key) => {
    try {
      const { stdout } = await execFileAsync(regExe(env), ['query', key, '/v', 'Path'], {
        timeout: REG_TIMEOUT_MS,
        windowsHide: true,
      });
      return parseRegistryPath(stdout);
    } catch {
      return null;
    }
  };
}

export function parseRegistryPath(output: string): string | null {
  return VALUE_LINE.exec(output)?.[1]?.trim() || null;
}

export function expandWindowsVars(value: string, env: NodeJS.ProcessEnv): string {
  return value.replace(/%([^%]+)%/g, (whole, name: string) => {
    const key = Object.keys(env).find(
      (candidate) => candidate.toUpperCase() === name.toUpperCase(),
    );
    return key === undefined ? whole : (env[key] ?? whole);
  });
}

export function toolFolders(env: NodeJS.ProcessEnv): string[] {
  const roots = [
    env.ProgramFiles,
    env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs'),
  ]
    .map((root) => root?.trim())
    .filter((root): root is string => Boolean(root));
  return [
    ...roots.map((root) => path.win32.join(root, 'Git', 'cmd')),
    ...(env.ProgramFiles?.trim() ? [path.win32.join(env.ProgramFiles, 'nodejs')] : []),
    ...(env.APPDATA?.trim() ? [path.win32.join(env.APPDATA, 'npm')] : []),
    ...(env.USERPROFILE?.trim() ? [path.win32.join(env.USERPROFILE, '.local', 'bin')] : []),
  ];
}

export function mergeWindowsPath(...parts: (string | null | undefined)[]): string {
  const seen = new Map<string, string>();
  for (const part of parts) {
    for (const raw of (part ?? '').split(';')) {
      const dir = raw.trim().replace(/^"(.*)"$/, '$1');
      const key = dir.replace(/[\\/]+$/, '').toLowerCase();
      if (dir && !seen.has(key)) seen.set(key, dir);
    }
  }
  return [...seen.values()].join(';');
}

export async function adoptWindowsPath(
  env: NodeJS.ProcessEnv,
  read: RegistryReader = registryReader(env),
  exists: (dir: string) => boolean = existsSync,
): Promise<void> {
  const [machine, user] = await Promise.all([read(MACHINE_KEY), read(USER_KEY)]);
  const fresh = [machine, user].map((value) => (value ? expandWindowsVars(value, env) : null));
  const installed = toolFolders(env).filter((dir) => exists(dir));
  const name = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  env[name] = mergeWindowsPath(env[name], ...fresh, installed.join(';'));
}
