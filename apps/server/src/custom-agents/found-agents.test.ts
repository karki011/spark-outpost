import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AcpRegistryEntry } from '@spark-outpost/contracts';
import { commandNames, findAgents, searchFolders } from './found-agents.ts';

const PLATFORM = 'darwin-aarch64';

const binary = (id: string, cmd: string, args: string[]): AcpRegistryEntry => ({
  id,
  name: id.toUpperCase(),
  version: '1.0.0',
  authors: ['Maker'],
  website: `https://${id}.test`,
  distribution: {
    binary: { [PLATFORM]: { archive: 'https://example.test/a.tgz', cmd, args } },
  },
});

const npx = (id: string, pkg: string, args: string[]): AcpRegistryEntry => ({
  id,
  name: id,
  version: '2.0.0',
  distribution: { npx: { package: pkg, args, env: { MODE: 'acp' } } },
});

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'spark-found-'));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

async function program(name: string, mode = 0o755) {
  const path = join(folder, name);
  await writeFile(path, '#!/bin/sh\n');
  await chmod(path, mode);
  return path;
}

describe('finding agents on this Mac', () => {
  it('matches a binary entry by its program name and fills its arguments', async () => {
    const path = await program('kiro-cli');

    const found = await findAgents(
      [binary('kiro', './kirocli/bin/kiro-cli', ['acp'])],
      [folder],
      PLATFORM,
    );

    expect(found).toEqual([
      {
        registryId: 'kiro',
        name: 'KIRO',
        maker: 'Maker',
        version: '1.0.0',
        path,
        args: ['acp'],
        env: {},
        docs: 'https://kiro.test',
      },
    ]);
  });

  it('links only to an https address', async () => {
    await program('kiro-cli');
    const entry = { ...binary('kiro', './kiro-cli', []), website: 'javascript:alert(1)' };
    const docsOf = async (item: AcpRegistryEntry) =>
      (await findAgents([item], [folder], PLATFORM))[0]?.docs;

    expect(await docsOf(entry)).toBeNull();
    expect(await docsOf({ ...entry, repository: 'https://example.test/kiro' })).toBe(
      'https://example.test/kiro',
    );
  });

  it('matches a package entry by its id or package name', async () => {
    await program('gemini');

    const found = await findAgents(
      [npx('gemini', '@google/gemini-cli@0.73.0', ['--acp'])],
      [folder],
      PLATFORM,
    );

    expect(found).toMatchObject([{ registryId: 'gemini', args: ['--acp'], env: { MODE: 'acp' } }]);
  });

  it('skips files it cannot run and the agents Spark already runs itself', async () => {
    await program('opencode', 0o644);
    await program('claude-agent-acp');

    const found = await findAgents(
      [binary('opencode', './opencode', ['acp']), binary('claude-acp', './claude-agent-acp', [])],
      [folder],
      PLATFORM,
    );

    expect(found).toEqual([]);
  });

  it('prefers the binary name over a package name for the same entry', () => {
    const names = commandNames([binary('kilo', './kilo', ['acp'])], PLATFORM);

    expect([...names.keys()]).toEqual(['kilo']);
  });

  it('searches the login PATH first, then the usual install folders', () => {
    expect(searchFolders('/a:/b:/a', '/home/me')).toEqual([
      '/a',
      '/b',
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/home/me/.local/bin',
      '/home/me/.npm-global/bin',
      '/home/me/.bun/bin',
    ]);
  });
});
