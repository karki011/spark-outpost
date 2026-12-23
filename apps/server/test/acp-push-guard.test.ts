import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import type { PermissionGate } from '../src/providers/provider.ts';
import { chat, providerFor, send, store } from './acp-live-chat-support.ts';
import { methodLog } from './live-session-support.ts';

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

function pushAddress(project: string): string {
  const [guard] = guards();
  const env = {
    ...process.env,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'include.path',
    GIT_CONFIG_VALUE_0: join(temp, guard!, 'push.gitconfig'),
  };
  const args = ['-C', project, 'remote', 'get-url', '--push', 'origin'];
  return execFileSync('git', args, { env, encoding: 'utf8' }).trim();
}

describe.skipIf(process.platform === 'win32')('pushing on a live session', () => {
  it.each(['claude', 'codex'] as const)(
    'follows each turn of %s on one process and leaves nothing behind',
    async (agent) => {
      const log = methodLog(store);
      const target = chat(providerFor(agentDefinitions[agent], log.file));
      const project = mkdtempSync(join(store, 'project-'));
      execFileSync('git', ['-C', project, 'init', '-q']);
      execFileSync('git', ['-C', project, 'remote', 'add', 'origin', REMOTE]);
      const addresses: string[] = [];
      for (const publishes of [false, true, false]) {
        await send(target, { project, approvals, publishes });
        addresses.push(pushAddress(project));
      }

      const blocked = `spark-outpost-no-push:///${REMOTE}`;
      expect(addresses).toEqual([blocked, REMOTE, blocked]);
      expect(log.count('initialize')).toBe(1);
      expect(guards()).toHaveLength(1);
      await target.provider.sessions?.closeAll();
      expect(guards()).toEqual([]);
    },
    30_000,
  );
});
