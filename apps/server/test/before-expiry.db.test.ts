import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProviderTurn } from '../src/providers/provider.ts';
import { summariesBeforeExpiry, type BeforeExpiry } from '../src/compaction/before-expiry.ts';
import {
  closeConversationSessions,
  closeProviderSession,
  SESSION_CLOSE_REASONS,
} from '../src/persistence/provider-sessions.ts';
import { updateProfile } from '../src/persistence/setup.ts';
import { eventually } from './support.ts';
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
let folders: string;
let hold: ((turn: ProviderTurn) => Promise<void>) | null;

beforeEach(async () => {
  hold = null;
  folders = mkdtempSync(join(tmpdir(), 'before-expiry-'));
  h = await startCompactionHarness(['compact'], {
    chatFolders: folders,
    recoveryEveryMs: 3_600_000,
    beforeCompact: async (turn) => hold?.(turn),
    summaries: (deps) => (before = summariesBeforeExpiry(deps)),
  });
});

afterEach(async () => {
  await h.stop();
  rmSync(folders, { recursive: true, force: true });
});

const SETTLED_THREAD = `INSERT INTO threads (conversation_id, parent_title, position, task, started_with, settled_at,
  settled_by)
  VALUES ($1, 'Lead', 0, 'Parse', '{}', now(), 'user')`;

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
    const settled = await compactionsOf(h, id);
    expect(settled).toHaveLength(1);
    expect(settled[0]?.tokens_after).toBe(next.run.usage?.contextUsed);
    expect(await sessionsOf(h, id)).toHaveLength(1);
  });

  it('records the size after when the session was closed as idle and resumed', async () => {
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 52);
    await sweep();
    const [summarized] = await sessionsOf(h, id);
    await closeProviderSession(h.t.db, summarized!.id, SESSION_CLOSE_REASONS.idle);

    const next = await say(h, id, 'Now the docs');
    const sessions = await sessionsOf(h, id);
    expect(sessions).toHaveLength(2);
    expect(sessions[1]?.session_id).toBe(summarized?.session_id);
    const [summary] = await compactionsOf(h, id);
    expect(summary?.tokens_after).toBe(next.run.usage?.contextUsed);
  });

  it('gives the size of a reply to the newest summary of the session only', async () => {
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    const [session] = await sessionsOf(h, id);
    await h.t.db.query(
      `INSERT INTO compactions (id, conversation_id, session_row_id, method, created_at)
       VALUES (gen_random_uuid(), $1, $2, 'agent', now() - interval '1 day')`,
      [id, session!.id],
    );
    await lastRequest(first.run.id, 52);
    await sweep();

    const next = await say(h, id, 'Now the docs');
    const sizes = (await compactionsOf(h, id)).map((row) => row.tokens_after);
    expect(sizes).toEqual([null, next.run.usage?.contextUsed]);
  });

  it('summarizes a chat without a camp in its own folder', async () => {
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 52);
    await sweep();

    const [reply, summary] = h.turns;
    expect(reply?.projectRoots).toHaveLength(1);
    expect(summary?.projectRoots).toEqual(reply?.projectRoots);
    expect(await compactionsOf(h, id)).toHaveLength(1);
  });

  it('goes by the last reply of the chat, not by a workflow run in its lane', async () => {
    const id = await newChat(h, 'hands-off');
    const reply = await say(h, id, 'Build the parser #ctx55');
    const lane = await say(h, id, 'Run the workflow #ctx56');
    await h.t.db.query(`UPDATE runs SET route = '{"workflowLane": true}' WHERE id = $1`, [
      lane.run.id,
    ]);
    await lastRequest(lane.run.id, 52);
    await sweep();
    expect(await compactPrompts(id)).toBe(0);

    await lastRequest(reply.run.id, 52);
    await sweep();
    expect(await compactPrompts(id)).toBe(1);
  });

  it('leaves a settled thread alone', async () => {
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 52);
    await h.t.db.query(SETTLED_THREAD, [id]);
    await sweep();
    expect(await compactPrompts(id)).toBe(0);
  });

  it('records nothing when the chat starts fresh during the summary', async () => {
    const id = await newChat(h, 'hands-off');
    const first = await say(h, id, 'Build the parser #ctx55');
    await lastRequest(first.run.id, 52);
    hold = async () => {
      await closeConversationSessions(h.t.db, h.t.workspaceId, id, SESSION_CLOSE_REASONS.fresh);
    };
    await sweep();
    expect(await compactPrompts(id)).toBe(1);
    expect(await compactionsOf(h, id)).toEqual([]);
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
    let started = false;
    hold = (turn) => {
      started = true;
      return new Promise((resolve) => {
        turn.signal.addEventListener('abort', () => resolve(), { once: true });
      });
    };
    await before.sweep();
    await eventually(async () => started || null);

    const next = await say(h, id, 'Now the docs #ctx55');
    expect(next.run.status).toBe('succeeded');
    expect(await compactionsOf(h, id)).toEqual([]);
  });
});
