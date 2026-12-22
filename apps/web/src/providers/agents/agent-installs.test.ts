import { describe, expect, it } from 'vitest';
import type { AgentInstall, InstalledAgent } from '@spark-outpost/contracts';
import { agentInstall, registryAgent, savedAgent } from './agent-install-fixtures.ts';
import { removeHint } from './AgentRemove.tsx';
import { agentOrigin, agentStatus } from './agent-status.ts';
import { installView } from './install-view.ts';
import {
  failureWords,
  packageWarning,
  receivedPercent,
  receivedWords,
  refusalLinkWords,
  registryFacts,
  spokenInstall,
  versionLine,
  versionMark,
} from './install-words.ts';
import { fitSquare } from './registry-icon-canvas.ts';
import { searchRegistry } from './registry-search.ts';
import { anyFinished, withInstall } from './use-agent-installs.ts';

const failed = (over: Partial<NonNullable<AgentInstall['failure']>> = {}): AgentInstall =>
  agentInstall({
    state: 'failed',
    failure: { step: 'downloading', reason: 'offline', message: 'The server is gone.', ...over },
  });

describe('registry search', () => {
  const agents = [
    registryAgent(),
    registryAgent({ registryId: 'kiro', name: 'Kiro', maker: 'Amazon', description: null }),
    registryAgent({ registryId: 'vibe', name: 'Mistral Vibe', maker: 'Mistral AI' }),
  ];
  const names = (query: string) => searchRegistry(agents, query).map((agent) => agent.name);

  it('matches name, maker and description, whatever the case or accents', () => {
    expect(names('KÍRO')).toEqual(['Kiro']);
    expect(names('amazon')).toEqual(['Kiro']);
    expect(names('extensible')).toEqual(['goose', 'Mistral Vibe']);
  });

  it('needs every word and keeps the order', () => {
    expect(names('agent mistral')).toEqual(['Mistral Vibe']);
    expect(names('  ')).toEqual(['goose', 'Kiro', 'Mistral Vibe']);
    expect(names('nothing like it')).toEqual([]);
  });
});

describe('install words', () => {
  it('lists maker, version, license and method, leaving out what is unknown', () => {
    expect(registryFacts(registryAgent())).toBe(
      'Block · 1.63.0 · Apache-2.0 · download, checked by sha256',
    );
    expect(registryFacts(registryAgent({ maker: null, license: null, method: null }))).toBe(
      '1.63.0',
    );
  });

  it('says a package is not checked, and by which registry', () => {
    expect(packageWarning('npx')).toContain('npm’s servers each time. Spark does not check');
    expect(packageWarning('uvx')).toContain('PyPI’s servers');
    expect(packageWarning('download')).toBeNull();
  });

  it('names what a refusal link opens', () => {
    expect(refusalLinkWords({ code: 'no_checksum', link: null }, 'Cursor')).toBe(
      'Get it from Cursor',
    );
    expect(refusalLinkWords({ code: 'needs_uvx', link: null }, 'x')).toBe('Get uv');
  });

  it('shows progress with and without a known size', () => {
    expect(receivedWords(agentInstall())).toBe('10.0 MB of 50.0 MB');
    expect(receivedPercent(agentInstall())).toBe(20);
    expect(receivedWords(agentInstall({ totalBytes: null }))).toBe('10.0 MB');
    expect(receivedPercent(agentInstall({ totalBytes: null }))).toBeNull();
  });

  it('names the step that failed and the next action once', () => {
    expect(failureWords(failed())).toEqual({
      title: 'Couldn’t install goose: stopped while downloading',
      message: 'The server is gone.',
      next: 'Check your internet connection, then try again.',
    });
    expect(failureWords(failed({ message: 'It stopped. Try again.' }))?.next).toBeNull();
    expect(failureWords(agentInstall())).toBeNull();
  });

  it('announces the step, never the byte count', () => {
    expect(spokenInstall(agentInstall({ receivedBytes: 1 }))).toBe(
      spokenInstall(agentInstall({ receivedBytes: 2 })),
    );
    expect(spokenInstall(agentInstall({ state: 'done' }))).toBe('Installed goose 1.63.0');
  });

  it('shows both versions only when an update exists', () => {
    expect(versionLine({ version: '1', updateAvailable: null })).toBe('1 installed');
    expect(versionLine({ version: '1', updateAvailable: '2' })).toBe(
      '1 installed · 2 in the registry',
    );
  });
});

describe('install view', () => {
  const at = Date.parse('2026-12-21T12:00:00.000Z');
  const done = agentInstall({ state: 'done', finishedAt: '2026-12-21T12:00:01.000Z' });

  it('shows a running install over an open confirm', () => {
    expect(installView(agentInstall(), true, at)).toBe('progress');
    expect(installView(failed(), true, at)).toBe('confirm');
    expect(installView(failed(), false, at)).toBe('failed');
  });

  it('shows next steps only for an install that finished while the page was open', () => {
    expect(installView(done, false, at)).toBe('done');
    expect(installView(done, false, at + 5000)).toBeNull();
    expect(installView(agentInstall({ state: 'cancelled' }), false, at)).toBeNull();
    expect(installView(null, false, at)).toBeNull();
  });
});

describe('install list', () => {
  it('notices an install that left the active states or the list', () => {
    const running = agentInstall();
    expect(anyFinished([running], [agentInstall({ state: 'testing' })])).toBe(false);
    expect(anyFinished([running], [agentInstall({ state: 'done' })])).toBe(true);
    expect(anyFinished([running], [])).toBe(true);
    expect(anyFinished([agentInstall({ state: 'done' })], [])).toBe(false);
  });

  it('keeps one install per agent', () => {
    const other = agentInstall({ id: 'x', registryId: 'kiro' });
    const next = agentInstall({ id: 'y' });
    expect(withInstall([agentInstall(), other], next)).toEqual([other, next]);
  });
});

describe('saved registry agents', () => {
  const installed = (over: Partial<InstalledAgent>): InstalledAgent => ({
    agentId: savedAgent().id,
    registryId: 'goose',
    name: 'goose',
    maker: 'Block',
    method: 'download',
    version: '1.63.0',
    state: 'ready',
    updateAvailable: null,
    updateNote: null,
    checkedAt: null,
    signingTeam: null,
    link: null,
    ...over,
  });

  it('puts a missing file or program before the last test', () => {
    expect(agentStatus(savedAgent(), installed({ state: 'missing_file' }))).toMatchObject({
      label: 'Missing file',
      hint: 'Reinstall 1.63.0',
    });
    expect(
      agentStatus(savedAgent(), installed({ state: 'missing_program', method: 'uvx' })).label,
    ).toBe('Needs uvx');
    expect(agentStatus(savedAgent(), installed({ updateAvailable: '1.64.0' })).hint).toBe(
      'Update to 1.64.0 available',
    );
  });

  it('says up to date only after a recent check that found nothing newer', () => {
    const now = Date.parse('2026-12-21T12:00:00.000Z');
    const label = (over: Partial<InstalledAgent>) =>
      versionMark(installed({ checkedAt: '2026-12-21T11:00:00.000Z', ...over }), now).label;
    const refusal = { code: 'no_checksum', link: null } as const;

    expect(label({})).toBe('Up to date');
    expect(label({ updateNote: { kind: 'refused', version: '1.64.0', refusal } })).toBe(
      'Spark can’t install 1.64.0',
    );
    expect(label({ updateNote: { kind: 'unlisted' } })).toBe('Not in the registry');
    expect(label({ checkedAt: '2026-12-01T11:00:00.000Z' })).toBe('Not checked lately');
    expect(label({ checkedAt: null })).toBe('Not checked lately');
  });

  it('puts a failed test before the older good one', () => {
    const lastTest = { problem: 'failed', message: 'It crashed.' } as const;
    expect(agentStatus(savedAgent({ lastTest }), installed({})).label).toBe('Test failed');
  });

  it('says where the agent came from', () => {
    expect(agentOrigin({ source: 'command' }, null)).toBe('by your command');
    expect(agentOrigin({ source: 'registry' }, installed({}))).toBe(
      'by Block · from the ACP registry',
    );
  });

  it('says what removing deletes and what stays', () => {
    expect(removeHint(savedAgent())).toContain(
      'Deletes Spark’s copy of goose. Its own settings and sign-in stay on this Mac.',
    );
    expect(removeHint(savedAgent({ installFolder: null }))).not.toContain('Deletes Spark’s copy');
    expect(removeHint(savedAgent({ source: 'command' }))).not.toContain('stay on this Mac');
  });
});

describe('icon placement', () => {
  it('fits any shape inside the square and fills it when the size is unknown', () => {
    expect(fitSquare(32, 16, 96)).toEqual({ x: 0, y: 24, width: 96, height: 48 });
    expect(fitSquare(0, 0, 96)).toEqual({ x: 0, y: 0, width: 96, height: 96 });
  });
});
