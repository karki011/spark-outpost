import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { agentInstallPreviewSchema, registryAgentListSchema } from '@spark-outpost/contracts';
import { decideInstall } from './install/decide.ts';
import type { PlanContext } from './install/engine-types.ts';
import { installPreview, registryAgentList, shownMaker } from './registry-list.ts';
import { parseRegistry } from './registry.ts';

const FIXTURE = join(import.meta.dirname, '../../test/fixtures/acp-registry.json');
const entries = parseRegistry(JSON.parse(readFileSync(FIXTURE, 'utf8')));
const context: PlanContext = { platform: 'darwin-aarch64', programs: new Set(['npx']), pins: [] };
const snapshot = { entries, fetchedAt: new Date(0), stale: false };

const entryOf = (id: string) => entries.find((entry) => entry.id === id)!;
const previewOf = (id: string) => {
  const entry = entryOf(id);
  return agentInstallPreviewSchema.parse(
    installPreview(entry, decideInstall(entry, context), {
      folder: id === 'kiro' ? '/Users/me/agents/kiro/1' : null,
      home: '/Users/me',
      sizeBytes: null,
      signingTeam: null,
    }),
  );
};

describe('the registry list', () => {
  it('lists every real entry by name except the agents Spark has built in', () => {
    const list = registryAgentListSchema.parse(
      registryAgentList(snapshot, [], context, decideInstall),
    );

    expect(list.agents).toHaveLength(entries.length - 2);
    const ids = list.agents.map(({ registryId }) => registryId);
    expect(ids).not.toContain('claude-acp');
    expect(ids).not.toContain('codex-acp');
    const names = list.agents.map(({ name }) => name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    for (const agent of list.agents) {
      expect((agent.method === null) !== (agent.refusal === null)).toBe(true);
    }
  });

  it('says why an entry can’t be installed and where to get it', () => {
    const { agents } = registryAgentList(snapshot, [], context, decideInstall);
    const refused = (id: string) => agents.find(({ registryId }) => registryId === id)?.refusal;

    expect(refused('cursor')).toMatchObject({
      code: 'no_checksum',
      link: expect.stringMatching(/^https:/) as string,
    });
    expect(refused('fast-agent')?.code).toBe('needs_uvx');
    expect(refused('cline')).toBeNull();
  });

  it('knows a missing index from an old one', () => {
    expect(registryAgentList(null, [], context, decideInstall).state).toBe('unavailable');
    expect(registryAgentList({ ...snapshot, stale: true }, [], context, decideInstall).state).toBe(
      'stale',
    );
  });

  it('shows a maker without the email address', () => {
    expect(shownMaker('Augment Code <support@augmentcode.com>')).toBe('Augment Code');
    expect(shownMaker('Meta')).toBe('Meta');
    expect(shownMaker(undefined)).toBeNull();
  });
});

describe('the install confirm', () => {
  it('names the address, checksum, folder and command of a download', () => {
    const preview = previewOf('kiro');

    expect(preview).toMatchObject({
      method: 'download',
      package: null,
      savedIn: '~/agents/kiro/1',
    });
    expect(preview.host).toBe(new URL(preview.address!).host);
    expect(preview.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(preview.runs.length).toBeGreaterThan(0);
  });

  it('names the exact package and nothing downloaded for npx', () => {
    expect(previewOf('cline')).toMatchObject({
      method: 'npx',
      package: 'cline@3.0.77',
      runs: ['npx', '-y', 'cline@3.0.77', '--acp'],
      address: null,
      savedIn: null,
      sha256: null,
    });
  });

  it('shows only the refusal for an entry Spark can’t install', () => {
    expect(previewOf('devin')).toMatchObject({
      method: null,
      refusal: { code: 'no_checksum' },
      runs: [],
      address: null,
    });
  });
});
