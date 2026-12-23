import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { createPushGuard } from '../src/agents/acp/push-guard.ts';
import type { PermissionGate } from '../src/providers/provider.ts';
import { chat, providerFor, send, store } from './acp-live-chat-support.ts';
import { methodLog, waitFor } from './live-session-support.ts';

const REMOTE = 'https://example.invalid/orders.git';
const approvals: PermissionGate = {
  review: async () => ({ outcome: 'cancelled', note: 'Not asked' }),
};

let temp: string;
let savedTemp: string | undefined;

beforeEach(() => {
  savedTemp = process.env.TMPDIR;
  temp = mkdtempSync(join(store, 'temp-'));
  process.env.TMPDIR = temp;
});

afterEach(() => {
  if (savedTemp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = savedTemp;
});

const guards = () => readdirSync(temp).filter((name) => name.startsWith('spark-push-'));

function gitProject(): string {
  const project = mkdtempSync(join(store, 'project-'));
  execFileSync('git', ['-C', project, 'init', '-q']);
  execFileSync('git', ['-C', project, 'remote', 'add', 'origin', REMOTE]);
  return project;
}

describe.skipIf(process.platform === 'win32')('pushing on a live session', () => {
  it.each(['claude', 'codex'] as const)(
    'follows each turn of %s on one process and leaves nothing behind',
    async (agent) => {
      const log = methodLog(store);
      const target = chat(providerFor(agentDefinitions[agent], log.file));
      const project = gitProject();
      const addresses: string[] = [];
      for (const publishes of [false, true, false]) {
        const turn = await send(target, { prompt: '#pushaddress', project, approvals, publishes });
        addresses.push(turn.text);
      }

      const blocked = `spark-outpost-no-push:///${REMOTE}`;
      expect(addresses).toEqual([
        expect.stringContaining(blocked),
        expect.not.stringContaining(blocked),
        expect.stringContaining(blocked),
      ]);
      expect(addresses[1]).toContain(REMOTE);
      expect(log.count('initialize')).toBe(1);
      expect(guards()).toHaveLength(1);
      await target.provider.sessions?.closeAll();
      expect(guards()).toEqual([]);
    },
    30_000,
  );

  it('stays as it was for a turn the agent starts on its own', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(agentDefinitions.claude, log.file));
    const project = gitProject();
    const cycles: string[] = [];
    target.provider.sessions?.onCycle((id) => cycles.push(id));
    const place = { project, approvals };
    await send(target, { ...place, prompt: '#later', publishes: true });
    await waitFor(() => cycles.length > 0);
    await send(target, { ...place, continuation: true, publishes: false });

    expect(readFileSync(join(temp, guards()[0]!, 'push.gitconfig'), 'utf8')).toBe('');
  }, 30_000);

  it('is not written again once the agent is gone', async () => {
    const guard = await createPushGuard(true);
    await guard.remove();
    await guard.apply(true);
    expect(guards()).toEqual([]);
  });
});
