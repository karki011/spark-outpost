import { afterEach, describe, expect, it } from 'vitest';
import { CHECKPOINT_OPTION } from '@spark-outpost/contracts';
import { decideApproval } from '../src/persistence/approvals.ts';
import {
  SESSION_CLOSE_REASONS,
  closeConversationSessions,
  sweepProviderSessions,
} from '../src/persistence/provider-sessions.ts';
import { updateProfile } from '../src/persistence/setup.ts';
import {
  compactionsOf,
  finished,
  newChat,
  pendingCard,
  percentOf,
  promptsOf,
  say,
  send,
  sessionsOf,
  startCompactionHarness,
  stepsOf,
  type CompactionHarness,
} from './compaction-support.ts';

let h: CompactionHarness;

afterEach(async () => {
  await h.stop();
});

const COLD_LINE = 'Context compacted after estimated prompt cache expiry';
const HOUR = 3600;

async function lastRequest(runId: string, secondsAgo: number, ttlSeconds: number | null) {
  await h.t.db.query(
    `INSERT INTO run_prompt_cache (run_id, first_key, first_write, last_key, last_context,
       last_at, ttl_seconds)
     VALUES ($1, 'main', 0, 'main', $2, now() - make_interval(secs => $3), $4)
     ON CONFLICT (run_id) DO UPDATE SET last_context = EXCLUDED.last_context,
       last_at = EXCLUDED.last_at, ttl_seconds = EXCLUDED.ttl_seconds`,
    [runId, percentOf(55), secondsAgo, ttlSeconds],
  );
}

const compacted = (steps: readonly string[]) => steps.some((step) => step.includes('ompact'));

describe('compaction when the prompt cache expired', { timeout: 60_000 }, () => {
  it('starts a fresh session from Spark’s summary, without /compact', async () => {
    h = await startCompactionHarness(['compact']);
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 3 * HOUR, 300);

    const next = await say(h, id, 'Now the docs');

    expect(next.run.status).toBe('succeeded');
    expect(next.steps).toContain(`${COLD_LINE} (idle 3h) (55% full)`);
    const rows = await compactionsOf(h, id);
    expect(rows.map((row) => row.method)).toEqual(['spark']);
    expect(rows[0]?.tokens_before).toBe(percentOf(55));
    const sessions = await sessionsOf(h, id);
    expect(sessions).toHaveLength(2);
    for (const session of sessions) {
      expect(promptsOf(h, session.session_id).some((prompt) => prompt.startsWith('/compact'))).toBe(
        false,
      );
    }
  });

  it('still starts from a summary after the idle sweep closed the session', async () => {
    h = await startCompactionHarness(['compact']);
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 12 * HOUR, HOUR);
    await h.t.db.query(
      `UPDATE provider_sessions SET last_used_at = now() - interval '12 hours'
       WHERE conversation_id = $1`,
      [id],
    );
    await sweepProviderSessions(h.t.db, { idleMs: 4 * HOUR * 1000 });

    const next = await say(h, id, 'Good morning, now the docs');

    expect(next.run.status).toBe('succeeded');
    expect((await compactionsOf(h, id)).map((row) => row.method)).toEqual(['spark']);
    const reasons = (await sessionsOf(h, id)).map((session) => session.close_reason);
    expect(reasons).toContain('compacted');
    expect(reasons).toHaveLength(2);
  });

  it('starts fresh after the idle sweep closed the session', async () => {
    h = await startCompactionHarness(['compact']);
    const id = await newChat(h, 'hands-off');
    await say(h, id, 'Build the parser #ctx55');
    await h.t.db.query(
      `UPDATE provider_sessions SET last_used_at = now() - interval '12 hours'
       WHERE conversation_id = $1`,
      [id],
    );
    await sweepProviderSessions(h.t.db, { idleMs: 4 * HOUR * 1000 });
    await closeConversationSessions(h.t.db, h.t.workspaceId, id, SESSION_CLOSE_REASONS.fresh);

    const next = await say(h, id, 'Now the docs');

    expect(next.run.status).toBe('succeeded');
    expect(await compactionsOf(h, id)).toEqual([]);
    const reasons = (await sessionsOf(h, id)).map((session) => session.close_reason);
    expect(reasons).toHaveLength(2);
    expect(reasons).toContain('started fresh');
  });

  it('resumes while the cache is warm, by the lifetime the last request reported', async () => {
    h = await startCompactionHarness(['compact']);
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 60, 300);
    const short = await say(h, id, 'Back after a minute #ctx55');
    expect(compacted(short.steps)).toBe(false);

    await lastRequest(short.run.id, 20 * 60, HOUR);
    const long = await say(h, id, 'Back after twenty minutes #ctx55');
    expect(compacted(long.steps)).toBe(false);

    await lastRequest(long.run.id, 3 * HOUR, null);
    const unknown = await say(h, id, 'No lifetime reported');
    expect(compacted(unknown.steps)).toBe(false);
    expect(await compactionsOf(h, id)).toEqual([]);
    expect(await sessionsOf(h, id)).toHaveLength(1);
  });

  it('does not reuse an expired record after a turn with no cache telemetry', async () => {
    h = await startCompactionHarness(['compact']);
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 60, 300);
    await say(h, id, 'Continue without telemetry #ctx55');
    await lastRequest(first.run.id, 360, 300);
    const next = await say(h, id, 'Write tests #ctx55');
    expect(compacted(next.steps)).toBe(false);
    expect(await compactionsOf(h, id)).toEqual([]);
  });

  it('does not reuse cache evidence recorded before native compaction', async () => {
    h = await startCompactionHarness(['compact']);
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 3 * HOUR, 300);
    await h.t.db.query(
      `INSERT INTO compactions (id, conversation_id, run_id, method)
       VALUES (gen_random_uuid(), $1, $2, 'agent-auto')`,
      [id, first.run.id],
    );
    const next = await say(h, id, 'Write tests #ctx55');
    expect(compacted(next.steps)).toBe(false);
    expect((await compactionsOf(h, id)).map((row) => row.method)).toEqual(['agent-auto']);
  });

  it('keeps the lifetime an earlier turn reported, and ignores another agent’s cache', async () => {
    h = await startCompactionHarness(['compact']);
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 4 * HOUR, 300);
    await h.t.db.query(`UPDATE runs SET provider = 'codex' WHERE id = $1`, [first.run.id]);
    const other = await say(h, id, 'Cache of another agent #ctx55');
    expect(compacted(other.steps)).toBe(false);

    await h.t.db.query(`UPDATE runs SET provider = 'claude' WHERE id = $1`, [first.run.id]);
    await lastRequest(other.run.id, 3 * HOUR, null);
    const next = await say(h, id, 'Read-only turn was the latest');
    expect(next.steps).toContain(`${COLD_LINE} (idle 3h) (55% full)`);
  });

  it('leaves a small chat and a chat with the setting off alone', async () => {
    h = await startCompactionHarness(['compact']);
    const id = await newChat(h, 'hands-off');
    const small = await say(h, id, 'Small chat #ctx40');
    await lastRequest(small.run.id, 3 * HOUR, 300);
    const afterSmall = await say(h, id, 'Still small #ctx55');
    expect(compacted(afterSmall.steps)).toBe(false);

    await updateProfile(h.t.db, h.t.workspaceId, { compactColdCache: false });
    await lastRequest(afterSmall.run.id, 3 * HOUR, 300);
    const off = await say(h, id, 'Setting off');
    expect(compacted(off.steps)).toBe(false);
    expect(await compactionsOf(h, id)).toEqual([]);
  });

  it('asks with its own card when automatic compaction is off, every time it is cold', async () => {
    h = await startCompactionHarness(['compact']);
    await updateProfile(h.t.db, h.t.workspaceId, { autoCompact: false });
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 3 * HOUR, 300);

    const kept = await send(h, id, 'Now the docs #ctx55');
    const card = await pendingCard(h, kept);
    const { rows } = await h.t.db.query<{ title: string; reason: string }>(
      'SELECT title, reason FROM approvals WHERE id = $1',
      [card.id],
    );
    expect(rows[0]?.title).toBe('This chat’s prompt cache may have expired');
    expect(rows[0]?.reason).toContain('This chat was idle 3h');
    expect(rows[0]?.reason).toContain('about 110K tokens');
    await decideApproval(h.t.db, h.t.workspaceId, card.id, {
      optionId: CHECKPOINT_OPTION.keepGoing,
      scope: 'once',
    });
    expect((await finished(h, kept)).status).toBe('succeeded');
    expect(compacted(await stepsOf(h, kept))).toBe(false);

    await lastRequest(kept, 3 * HOUR, 300);
    const again = await send(h, id, 'And the tests');
    const second = await pendingCard(h, again);
    await decideApproval(h.t.db, h.t.workspaceId, second.id, {
      optionId: CHECKPOINT_OPTION.compactNow,
      scope: 'once',
    });
    expect((await finished(h, again)).status).toBe('succeeded');
    expect((await compactionsOf(h, id)).map((row) => row.method)).toEqual(['spark']);
  });
});
