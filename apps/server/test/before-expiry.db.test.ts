import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { summariesBeforeExpiry, type BeforeExpiry } from '../src/compaction/before-expiry.ts';
import { updateProfile } from '../src/persistence/setup.ts';
import {
  compactionsOf,
  newChat,
  percentOf,
  promptsOf,
  say,
  sessionsOf,
  startCompactionHarness,
  type CompactionHarness,
} from './compaction-support.ts';

let h: CompactionHarness;
let before: BeforeExpiry;

beforeEach(async () => {
  h = await startCompactionHarness();
  before = summariesBeforeExpiry({
    db: h.t.db,
    runStore: pgRunStore(h.t.db),
    providers: h.providers,
    leaseSeconds: 30,
  });
});

afterEach(async () => {
  await before.stop();
  await h.stop();
});

async function lastRequest(runId: string, minutesAgo: number, ttlSeconds = 3600) {
  await h.t.db.query(
    `INSERT INTO run_prompt_cache (run_id, first_key, first_write, last_key, last_context,
       last_at, ttl_seconds)
     VALUES ($1, 'main', 0, 'main', $2, now() - make_interval(mins => $3), $4)
     ON CONFLICT (run_id) DO UPDATE SET last_at = EXCLUDED.last_at,
       ttl_seconds = EXCLUDED.ttl_seconds`,
    [runId, percentOf(55), minutesAgo, ttlSeconds],
  );
}

async function sweep() {
  await before.sweep();
  await before.settle();
}

async function compactPrompts(id: string): Promise<number> {
  const sessions = await sessionsOf(h, id);
  return sessions
    .flatMap((session) => promptsOf(h, session.session_id))
    .filter((prompt) => prompt.startsWith('/compact')).length;
}

describe('a summary before the prompt cache expires', { timeout: 60_000 }, () => {
  it('summarizes a large idle chat once and carries on in the same session', async () => {
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 52);
    await sweep();
    await sweep();

    expect(await compactPrompts(id)).toBe(1);
    const rows = await compactionsOf(h, id);
    expect(rows.map((row) => row.method)).toEqual(['agent']);
    expect(rows[0]?.tokens_before).toBe(percentOf(55));

    await lastRequest(first.run.id, 180);
    const next = await say(h, id, 'Now the docs');
    expect(next.run.status).toBe('succeeded');
    expect(await compactionsOf(h, id)).toHaveLength(1);
    expect(await sessionsOf(h, id)).toHaveLength(1);
  });

  it('leaves a chat alone outside the window, with a short cache, or when small', async () => {
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    for (const [minutes, ttl] of [
      [40, 3600],
      [70, 3600],
      [52, 300],
    ] as const) {
      await lastRequest(first.run.id, minutes, ttl);
      await sweep();
    }
    const small = await newChat(h, 'hands-off');
    const reply = await say(h, small, 'A short question #ctx20');
    await lastRequest(reply.run.id, 52);
    await sweep();

    expect(await compactPrompts(id)).toBe(0);
    expect(await compactPrompts(small)).toBe(0);
  });

  it.each([{ compactIdleConversations: false }, { autoCompact: false }])(
    'does nothing with %o',
    async (setting) => {
      await updateProfile(h.t.db, h.t.workspaceId, setting);
      const id = await newChat(h, 'hands-off');
      const first = await say(h, id, 'Build the parser #ctx55');
      await lastRequest(first.run.id, 52);
      await sweep();
      expect(await compactPrompts(id)).toBe(0);
    },
  );

  it('stops for a message and records no summary', async () => {
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 52);
    await before.sweep();
    await before.interrupt(id);

    expect(await compactionsOf(h, id)).toEqual([]);
    const next = await say(h, id, 'Now the docs #ctx55');
    expect(next.run.status).toBe('succeeded');
  });
});
