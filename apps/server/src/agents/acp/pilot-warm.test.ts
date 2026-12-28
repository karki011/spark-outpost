import { expect, it, vi, afterEach } from 'vitest';
import type { ProviderTurn } from '../../providers/provider.ts';
import type { AcpProviderOptions } from './acp-provider.ts';
import { createPilotWarm } from './pilot-warm.ts';
import type { LaunchPlan } from './turn-launch.ts';
import type { LiveConnection } from './live-connection.ts';
import { liveTools } from './live-tools.ts';

vi.mock('./turn-launch.ts', () => ({ discardScratch: vi.fn(async () => undefined) }));
afterEach(() => {
  vi.useRealTimers();
});

function fixture() {
  const pool = createPilotWarm(10000);
  const turn = {
    sparkScope: {
      workspaceId: 'w',
      conversationId: 'c',
      runId: 'old',
      assistant: true,
      readOnly: true,
      pilot: true,
    },
    settings: { method: 'cli', model: 'sonnet' },
    signal: new AbortController().signal,
  } as ProviderTurn;
  const grant = { token: '', url: 'http://127.0.0.1:1000/mcp', offered: 'mac', revoke: vi.fn() };
  const restore = vi.fn(async () => grant);
  const options = {
    definition: { id: 'claude' },
    sparkTools: { port: 1000, restore },
  } as unknown as AcpProviderOptions;
  const plan = (home: string) =>
    ({
      scratch: home,
      workspace: { home, cwd: home, spark: { name: 'test', pilot: true } },
      key: { cwd: home, permission: 'safe' },
    }) as unknown as LaunchPlan;
  const revoke = vi.fn();
  const connection = {
    home: 'original',
    opened: () => ({ init: {} }),
    gone: () => false,
    waiting: () => false,
    kill: vi.fn(async () => {}),
    discard: vi.fn(async () => {}),
    tools: liveTools({
      name: 'test',
      browser: false,
      grant: { ...grant, token: 'original', revoke },
    }),
  } as unknown as LiveConnection;
  const next = {
    ...turn,
    pilotPrevious: 'old' as string | null,
    sparkScope: { ...turn.sparkScope!, runId: 'new' },
  };
  expect(pool.keep(options, turn, plan('original'), connection)).toBe(true);
  return { pool, options, plan, next, restore, grant, connection, revoke };
}
it('keeps the live session, revokes access while idle and checks the new run on every turn', async () => {
  const { pool, options, plan, next, restore, grant, connection, revoke } = fixture();
  expect(revoke).toHaveBeenCalledOnce();
  expect(restore).not.toHaveBeenCalled();
  const current = plan('next');
  const key = connection.tools!.key;
  expect((await pool.take(options, next, current))?.connection).toBe(connection);
  expect(current.workspace.cwd).toBe('original');
  expect(restore).toHaveBeenCalledWith(next.sparkScope, key);
  expect(await pool.take(options, next, current)).toBeUndefined();
  expect(pool.keep(options, next, current, connection)).toBe(true);
  expect(grant.revoke).toHaveBeenCalledOnce();
  expect(connection.tools!.key).toEqual(key);
  await pool.shutdown();
  expect(connection.discard).toHaveBeenCalledOnce();
});
it.each(['model', 'reset', 'conversation', 'workspace', 'rules'])(
  'discards a session on %s change',
  async (kind) => {
    const { pool, options, plan, next, connection, restore } = fixture();
    const current = plan('next');
    if (kind === 'model') next.settings.model = 'changed';
    if (kind === 'reset') next.pilotPrevious = null;
    if (kind === 'conversation') next.sparkScope.conversationId = 'other';
    if (kind === 'workspace') next.sparkScope.workspaceId = 'other';
    if (kind === 'rules') current.key = { ...current.key, permission: 'different' };
    expect(await pool.take(options, next, current)).toBeUndefined();
    expect(connection.discard).toHaveBeenCalledOnce();
    expect(restore).not.toHaveBeenCalled();
  },
);
it('rejects a change to offered tools and revokes the new grant', async () => {
  const { pool, options, plan, next, grant, connection } = fixture();
  grant.offered = 'changed';
  expect(await pool.take(options, next, plan('next'))).toBeUndefined();
  expect(grant.revoke).toHaveBeenCalledOnce();
  expect(connection.discard).toHaveBeenCalledOnce();
});
it('expires even when no more requests arrive', async () => {
  vi.useFakeTimers();
  const { pool, options, plan, next, connection } = fixture();
  await vi.advanceTimersByTimeAsync(10001);
  expect(connection.discard).toHaveBeenCalledOnce();
  expect(await pool.take(options, next, plan('next'))).toBeUndefined();
});

it('revokes a restored grant when the turn aborts during restore', async () => {
  const { pool, options, next, plan, grant, restore, connection } = fixture();
  expect(pool.workdirs()).toEqual(['original']);
  expect(pool.conversations()).toEqual([next.sparkScope.conversationId]);
  const controller = new AbortController();
  restore.mockImplementationOnce(async () => {
    controller.abort();
    return grant;
  });
  await expect(
    pool.take(options, { ...next, signal: controller.signal }, plan('next')),
  ).rejects.toThrow();
  expect(grant.revoke).toHaveBeenCalledOnce();
  expect(connection.discard).toHaveBeenCalledOnce();
  expect(pool.workdirs()).toEqual([]);
});
