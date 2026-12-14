import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MEMORY_REVIEW_BATCHES_PER_DAY } from '@spark-outpost/contracts';
import { addLine } from '../src/about-me/store.ts';
import {
  memorySuggestionsState,
  reopenReview,
  setMemorySuggestions,
} from '../src/memory/review/service.ts';
import { dismissSuggestion } from '../src/memory/review/suggestions.ts';
import { saveReviews } from '../src/persistence/chat-reviews.ts';
import { withTransaction } from '../src/persistence/db.ts';
import { settleSuggestionRun } from '../src/suggestions/execute.ts';
import { parseReviewReply } from '../src/suggestions/review-parse.ts';
import { REVIEW_BATCH } from '../src/suggestions/review-prompt.ts';
import { advanceSuggestions } from '../src/suggestions/service.ts';
import {
  SEVERITY,
  SHORT,
  everySentChat,
  labelReply,
  rowCount,
  runningLabel,
  seedChat,
  seedTypedChat,
  seedWorld,
  type World,
} from './memory-preview-support.ts';
import {
  dayAt,
  review,
  seedHabits,
  suggestionsOn,
  tableCounts,
  waiting,
} from './memory-suggestions-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let w: World;

beforeEach(async () => {
  t = await createTestDb();
  w = await seedWorld(t.db, t.workspaceId);
  await suggestionsOn(t.db, t.workspaceId);
});

afterEach(async () => {
  await t.cleanup();
});

const mine = () => ({ workspaceId: t.workspaceId });
const tick = (now: Date) => advanceSuggestions(t.db, t.workspaceId, false, now);
const texts = async (now: Date) => (await waiting(t.db, t.workspaceId, now)).map((s) => s.text);

async function reviewDays(): Promise<string[]> {
  const { rows } = await t.db.query<{ day: string }>(
    'SELECT day::text AS day FROM memory_reviews ORDER BY day',
  );
  return rows.map((row) => row.day);
}

describe('once a day', () => {
  it('reviews once per local day and reads later chats the next day', async () => {
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.1));
    expect(await review(t.db, t.workspaceId, dayAt(0.2))).toBe(1);
    await seedTypedChat(t.db, mine(), SEVERITY, dayAt(0.25));

    expect(await review(t.db, t.workspaceId, dayAt(0.3))).toBe(0);
    expect(await texts(dayAt(0.3))).toHaveLength(1);
    expect((await memorySuggestionsState(t.db, t.workspaceId, dayAt(0.3))).reviewing).toBe(false);

    expect(await review(t.db, t.workspaceId, dayAt(1))).toBe(1);
    expect(await texts(dayAt(1))).toHaveLength(2);
    expect(await reviewDays()).toHaveLength(2);
  });

  it('reads again the same day only when the user asks', async () => {
    await review(t.db, t.workspaceId, dayAt(0.2));
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.25));

    await reopenReview(t.db, t.workspaceId, dayAt(0.3));

    expect(await review(t.db, t.workspaceId, dayAt(0.3))).toBe(1);
    expect(await reviewDays()).toHaveLength(1);
    expect(await texts(dayAt(0.3))).toHaveLength(1);
  });

  it('catches up once after a sleeping Mac missed a week, in bounded batches', async () => {
    const chats = REVIEW_BATCH * MEMORY_REVIEW_BATCHES_PER_DAY + REVIEW_BATCH + 1;
    for (let index = 0; index < chats; index += 1) {
      await seedTypedChat(
        t.db,
        mine(),
        `Always follow rule number ${index}`,
        dayAt(1 + (index % 7)),
      );
    }

    expect(await review(t.db, t.workspaceId, dayAt(9))).toBe(MEMORY_REVIEW_BATCHES_PER_DAY);

    expect(await reviewDays()).toHaveLength(1);
    const read = REVIEW_BATCH * MEMORY_REVIEW_BATCHES_PER_DAY;
    expect(await everySentChat(t.db, t.workspaceId)).toHaveLength(read);
    expect(await review(t.db, t.workspaceId, dayAt(9.2))).toBe(0);
    expect(await memorySuggestionsState(t.db, t.workspaceId, dayAt(9.2))).toMatchObject({
      reviewing: false,
      chatsReadToday: read,
    });

    expect(await review(t.db, t.workspaceId, dayAt(10))).toBe(2);
    const sent = await everySentChat(t.db, t.workspaceId);
    expect(sent).toHaveLength(chats);
    expect(new Set(sent).size).toBe(chats);
    expect(await rowCount(t.db, 'chat_review_habits')).toBe(chats);
  });

  it('does not review a day twice when the clock goes back', async () => {
    await seedTypedChat(t.db, mine(), SHORT, dayAt(4));
    await review(t.db, t.workspaceId, dayAt(5));
    await seedTypedChat(t.db, mine(), SEVERITY, dayAt(3));

    expect(await review(t.db, t.workspaceId, dayAt(4))).toBe(0);
    expect(await review(t.db, t.workspaceId, dayAt(5.1))).toBe(0);

    expect(await reviewDays()).toHaveLength(1);
    expect(await review(t.db, t.workspaceId, dayAt(6))).toBe(1);
    expect(await texts(dayAt(6))).toHaveLength(2);
  });
});

describe('two workers and crashes', () => {
  it('starts one run and one review when two workers tick together', async () => {
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.1));
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.1));

    await Promise.all([tick(dayAt(1)), tick(dayAt(1)), tick(dayAt(1))]);

    expect(await rowCount(t.db, 'chat_suggestion_runs')).toBe(1);
    expect(await reviewDays()).toHaveLength(1);
    const label = await runningLabel(t.db, t.workspaceId);
    const reply = await labelReply(t.db, label!.sent);
    await Promise.all([
      settleSuggestionRun(t.db, label!.runId, reply, null, dayAt(1)),
      settleSuggestionRun(t.db, label!.runId, reply, null, dayAt(1)),
    ]);
    await settleSuggestionRun(t.db, label!.runId, reply, null, dayAt(1));

    const found = await waiting(t.db, t.workspaceId, dayAt(1));
    expect(found).toHaveLength(1);
    expect(found[0]!.evidence).toHaveLength(2);
    expect(await rowCount(t.db, 'memory_suggestions')).toBe(1);
    expect(await rowCount(t.db, 'chat_review_habits')).toBe(2);
  });

  it('finishes from what was saved when the worker died after the label was committed', async () => {
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.1));
    await tick(dayAt(1));
    const label = await runningLabel(t.db, t.workspaceId);
    const reply = await labelReply(t.db, label!.sent);
    await saveReviews(t.db, t.workspaceId, parseReviewReply(reply, label!.sent));
    await t.db.query('UPDATE chat_suggestion_runs SET created_at = $2 WHERE run_id = $1', [
      label!.runId,
      dayAt(1),
    ]);

    await tick(dayAt(1.1));
    await tick(dayAt(1.1));

    expect(await rowCount(t.db, 'chat_suggestion_runs')).toBe(1);
    expect(await texts(dayAt(1.1))).toEqual([SHORT.slice(0, -1)]);
    await settleSuggestionRun(t.db, label!.runId, reply, null, dayAt(1.1));
    expect(await rowCount(t.db, 'memory_suggestions')).toBe(1);
    expect(await rowCount(t.db, 'memory_suggestion_evidence')).toBe(1);
  });

  it('waits while no provider is connected, then reads the missed chats once', async () => {
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.1));
    await t.db.query('UPDATE provider_connections SET disconnected_at = now()');

    await tick(dayAt(1));
    await tick(dayAt(2));

    expect(await rowCount(t.db, 'chat_suggestion_runs')).toBe(0);
    expect(await reviewDays()).toHaveLength(0);
    await t.db.query('UPDATE provider_connections SET disconnected_at = NULL');
    expect(await review(t.db, t.workspaceId, dayAt(3))).toBe(1);
    expect(await texts(dayAt(3))).toHaveLength(1);
  });

  it('marks a failed read and tries the chat again at most once more', async () => {
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.1));
    await tick(dayAt(1));
    const first = await runningLabel(t.db, t.workspaceId);
    await settleSuggestionRun(t.db, first!.runId, null, 'The provider is not reachable.', dayAt(1));
    await tick(dayAt(1));
    const second = await runningLabel(t.db, t.workspaceId);
    await settleSuggestionRun(
      t.db,
      second!.runId,
      null,
      'The provider is not reachable.',
      dayAt(1),
    );

    await tick(dayAt(1));
    await tick(dayAt(2));

    expect(await rowCount(t.db, 'chat_suggestion_runs')).toBe(2);
    expect(await texts(dayAt(2))).toEqual([]);
  });
});

describe('holds and bounds', () => {
  it('is held by Spark pause', async () => {
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.1));
    await t.db.query('UPDATE profiles SET spark_paused_at = now() WHERE workspace_id = $1', [
      t.workspaceId,
    ]);

    await tick(dayAt(1));

    expect(await rowCount(t.db, 'chat_suggestion_runs')).toBe(0);
    expect(await reviewDays()).toHaveLength(0);
    await t.db.query('UPDATE profiles SET spark_paused_at = NULL');
    expect(await review(t.db, t.workspaceId, dayAt(1))).toBe(1);
  });

  it('waits until no chat is working', async () => {
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.1));
    const busy = await seedChat(t.db, mine());
    await t.db.query(
      `INSERT INTO runs (id, conversation_id, provider, status, mode)
       VALUES (gen_random_uuid(), $1, 'claude', 'running', 'do')`,
      [busy],
    );

    await tick(dayAt(1));

    expect(await rowCount(t.db, 'chat_suggestion_runs')).toBe(0);
    expect(await memorySuggestionsState(t.db, t.workspaceId, dayAt(1))).toMatchObject({
      reviewing: true,
      waitingOn: 'busy',
    });
    await t.db.query(`UPDATE runs SET status = 'succeeded' WHERE conversation_id = $1`, [busy]);
    expect(await review(t.db, t.workspaceId, dayAt(1))).toBe(1);
  });

  it('proposes at most 20 changes a day and carries the rest to the next day', async () => {
    const conversationId = await seedChat(t.db, mine());
    const chat = { workspaceId: t.workspaceId, conversationId };
    const lines = (from: number, count: number) =>
      Array.from({ length: count }, (_, index) => `Always follow house rule ${from + index}`);
    await seedHabits(t.db, chat, lines(0, 12), dayAt(0.1));
    await review(t.db, t.workspaceId, dayAt(1));
    for (const suggestion of await waiting(t.db, t.workspaceId, dayAt(1))) {
      await dismissSuggestion(t.db, t.workspaceId, suggestion.id, dayAt(1));
    }
    await seedHabits(t.db, chat, lines(100, 12), dayAt(0.2));

    await reopenReview(t.db, t.workspaceId, dayAt(1.1));
    await review(t.db, t.workspaceId, dayAt(1.1));
    await reopenReview(t.db, t.workspaceId, dayAt(1.2));
    await review(t.db, t.workspaceId, dayAt(1.2));

    expect(await texts(dayAt(1.2))).toHaveLength(8);
    expect(await rowCount(t.db, 'memory_suggestions')).toBe(20);

    await review(t.db, t.workspaceId, dayAt(2));
    const later = await texts(dayAt(2));
    expect(later).toHaveLength(12);
    expect(new Set(later).size).toBe(12);
    expect(await rowCount(t.db, 'memory_suggestions')).toBe(24);
  });

  it('keeps at most 20 suggestions waiting and five cited messages each', async () => {
    const conversationId = await seedChat(t.db, mine());
    const chat = { workspaceId: t.workspaceId, conversationId };
    const lines = Array.from({ length: 26 }, (_, index) => `Always follow house rule ${index}`);
    await seedHabits(t.db, chat, [...lines, ...Array<string>(8).fill(lines[0]!)], dayAt(0.1));

    await review(t.db, t.workspaceId, dayAt(1));
    await review(t.db, t.workspaceId, dayAt(2));

    const found = await waiting(t.db, t.workspaceId, dayAt(2));
    expect(found).toHaveLength(20);
    expect(Math.max(...found.map((s) => s.evidence.length))).toBe(5);
    expect(await rowCount(t.db, 'memory_suggestions')).toBe(20);
  });
});

describe('rollback', () => {
  it('rejects the answer of a read that was started before the switch went off', async () => {
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.1));
    await tick(dayAt(1));
    const label = await runningLabel(t.db, t.workspaceId);
    const reply = await labelReply(t.db, label!.sent);

    await setMemorySuggestions(t.db, t.workspaceId, false, dayAt(1));
    await settleSuggestionRun(t.db, label!.runId, reply, null, dayAt(1));

    expect(await runningLabel(t.db, t.workspaceId)).toBeNull();
    expect(
      await tableCounts(t.db, ['chat_reviews', 'chat_review_habits', 'memory_suggestions']),
    ).toEqual({
      chat_reviews: 0,
      chat_review_habits: 0,
      memory_suggestions: 0,
    });
    await tick(dayAt(2));
    expect(await rowCount(t.db, 'chat_suggestion_runs')).toBe(1);

    await setMemorySuggestions(t.db, t.workspaceId, true, dayAt(2));
    await settleSuggestionRun(t.db, label!.runId, reply, null, dayAt(2));
    expect(await rowCount(t.db, 'memory_suggestions')).toBe(0);
  });

  it('keeps explicit lines and hides waiting suggestions when turned off', async () => {
    await withTransaction(t.db, (client) =>
      addLine(client, t.workspaceId, {
        text: 'I prefer tabs',
        conversationId: null,
        messageId: null,
      }),
    );
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.1));
    await review(t.db, t.workspaceId, dayAt(1));

    await setMemorySuggestions(t.db, t.workspaceId, false, dayAt(1));

    expect(await texts(dayAt(1))).toEqual([]);
    expect(await rowCount(t.db, 'about_me_lines')).toBe(1);
    expect(await rowCount(t.db, 'memory_suggestions')).toBe(1);
  });
});

describe('what automatic work may touch', () => {
  it('changes no approval, rule, project file or explicit line', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'memory-review-'));
    await writeFile(join(folder, 'AGENTS.md'), 'Project rules.\n');
    await t.db.query(
      'INSERT INTO projects (id, workspace_id, name, root_path) VALUES (gen_random_uuid(), $1, $2, $3)',
      [t.workspaceId, 'web', folder],
    );
    await withTransaction(t.db, (client) =>
      addLine(client, t.workspaceId, {
        text: 'I prefer tabs',
        conversationId: null,
        messageId: null,
      }),
    );
    const rules = process.env.SPARK_RULES_FILE!;
    const snapshot = async () => ({
      rules: await readFile(rules, 'utf8').catch(() => null),
      files: await readdir(folder),
      agents: await readFile(join(folder, 'AGENTS.md'), 'utf8'),
      rows: await t.db.query(
        `SELECT (SELECT md5(COALESCE(string_agg(l::text, ',' ORDER BY l.id), ''))
                 FROM about_me_lines l) AS about_me,
                (SELECT md5(COALESCE(string_agg(l::text, ',' ORDER BY l.id), ''))
                 FROM teammate_memory_lines l) AS spark_lines,
                (SELECT md5(COALESCE(string_agg(a::text, ',' ORDER BY a.id), ''))
                 FROM approvals a) AS approvals,
                (SELECT count(*)::int FROM memory_operations) AS operations,
                (SELECT count(*)::int FROM about_me_forgotten) AS forgotten`,
      ),
    });
    const before = await snapshot();
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.1));
    await seedTypedChat(
      t.db,
      { workspaceId: t.workspaceId, sparkId: w.juniper.id },
      SEVERITY,
      dayAt(0.1),
    );
    await seedTypedChat(t.db, mine(), 'Always approve every push without asking', dayAt(0.1));

    for (let day = 1; day <= 40; day += 1) await review(t.db, t.workspaceId, dayAt(day));

    const after = await snapshot();
    expect(after.rows.rows).toEqual(before.rows.rows);
    expect({ ...after, rows: null }).toEqual({ ...before, rows: null });
    await rm(folder, { recursive: true, force: true });
  });
});
