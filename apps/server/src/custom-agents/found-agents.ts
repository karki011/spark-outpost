import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, delimiter, join, resolve } from 'node:path';
import type { AcpRegistryEntry, FoundAgent } from '@spark-outpost/contracts';

const BUILT_IN = new Set(['claude-acp', 'codex-acp']);

interface Candidate {
  entry: AcpRegistryEntry;
  args: string[];
  env: Record<string, string>;
}

export function platformKey(arch: string = process.arch): string {
  return arch === 'arm64' ? 'darwin-aarch64' : 'darwin-x86_64';
}

function packageName(spec: string): string {
  const unscoped = spec.startsWith('@') ? spec.slice(spec.indexOf('/') + 1) : spec;
  return unscoped.split(/[@=<>~]/)[0] ?? unscoped;
}

export function commandNames(
  entries: readonly AcpRegistryEntry[],
  platform: string,
): Map<string, Candidate> {
  const names = new Map<string, Candidate>();
  const add = (name: string, candidate: Candidate) => {
    if (name && !names.has(name)) names.set(name, candidate);
  };
  for (const entry of entries) {
    if (BUILT_IN.has(entry.id)) continue;
    const { binary, npx, uvx } = entry.distribution;
    const build = binary?.[platform];
    if (build) {
      add(basename(build.cmd), { entry, args: build.args ?? [], env: build.env ?? {} });
      continue;
    }
    const pkg = npx ?? uvx;
    if (!pkg) continue;
    const candidate = { entry, args: pkg.args ?? [], env: pkg.env ?? {} };
    add(packageName(pkg.package), candidate);
    add(entry.id, candidate);
  }
  return names;
}

export function searchFolders(loginPath: string | null, home: string = homedir()): string[] {
  const fromPath = (loginPath ?? '').split(delimiter).filter(Boolean);
  const extra = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    join(home, '.local', 'bin'),
    join(home, '.npm-global', 'bin'),
    join(home, '.bun', 'bin'),
  ];
  return [...new Set([...fromPath, ...extra])];
}

async function isProgram(path: string): Promise<boolean> {
  try {
    const info = await stat(path);
    if (!info.isFile()) return false;
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function findAgents(
  entries: readonly AcpRegistryEntry[],
  folders: readonly string[],
  platform: string = platformKey(),
): Promise<FoundAgent[]> {
  const names = commandNames(entries, platform);
  const found = new Map<string, FoundAgent>();
  for (const folder of folders) {
    for (const [name, candidate] of names) {
      const { entry } = candidate;
      if (found.has(entry.id)) continue;
      const path = resolve(folder, name);
      if (!(await isProgram(path))) continue;
      found.set(entry.id, {
        registryId: entry.id,
        name: entry.name,
        maker: entry.authors?.[0] ?? null,
        version: entry.version,
        path,
        args: candidate.args,
        env: candidate.env,
        docs: entry.website ?? entry.repository ?? null,
      });
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}
