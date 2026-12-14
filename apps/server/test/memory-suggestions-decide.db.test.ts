import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MEMORY_REVIEW_BATCHES_PER_DAY } from '@spark-outpost/contracts';
import { listLines, replaceLines } from '../src/about-me/store.ts';
import { undoMemoryCommand } from '../src/memory/command.ts';
import { rescanSuggestions } from '../src/memory/review/derive.ts';
import {
  dueReview,
  finishReview,
  offerDismissedAgain,
  recordReviewBatch,
  setMemorySuggestions,
} from '../src/memory/review/service.ts';
import { acceptSuggestion, dismissSuggestion } from '../src/memory/review/suggestions.ts';
import { sparkMemoryView } from '../src/memory/spark-lines.ts';
import { withTransaction } from '../src/persistence/db.ts';
import { claimReviewDay, reviewState, spendReviewBatch } from '../src/persistence/memory-review.ts';
import { localDay } from '../src/recap/week.ts';
import {
  SEVERITY,
  SHORT,
  beginPreview,
  currentPreview,
  drainLabels,
  rowCount,
  seedChat,
  seedTurn,
  seedTypedChat,
  seedWorld,
  type World,
} from './memory-preview-support.ts';
import { dayAt, review, seedHabits, suggestionsOn, waiting } from './memory-suggestions-support.ts';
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
const forJuniper = () => ({ workspaceId: t.workspaceId, sparkId: w.juniper.id });
const texts = async (now: Date) => (await waiting(t.db, t.workspaceId, now)).map((s) => s.text);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function oneEach(now = dayAt(2)) {
  await seedTypedChat(t.db, mine(), SHORT, dayAt(1));
  await seedTypedChat(t.db, forJuniper(), SEVERITY, dayAt(1));
  await review(t.db, t.workspaceId, now);
  const found = await waiting(t.db, t.workspaceId, now);
  return {
    about: found.find((s) => s.target.kind === 'about_me')!,
    spark: found.find((s) => s.target.kind === 'spark')!,
  };
}

describe('accepting a suggestion', () => {
  it('returns the first result when the same accept is sent again', async () => {
    const { about } = await oneEach();
    const operationId = randomUUID();
    const send = () => acceptSuggestion(t.db, t.workspaceId, about.id, { operationId }, dayAt(2));

    const first = await send();
    const again = await send();

    expect(first).toMatchObject({ outcome: 'added', operationId });
    expect(again).toEqual(first);
    expect(await rowCount(t.db, 'about_me_lines')).toBe(1);
    expect(await rowCount(t.db, 'memory_operations')).toBe(1);
  });

  it('still says a suggestion is gone to an accept that never decided it', async () => {
    const { about } = await oneEach();
    await acceptSuggestion(t.db, t.workspaceId, about.id, { operationId: randomUUID() }, dayAt(2));

    const other = await acceptSuggestion(
      t.db,
      t.workspaceId,
      about.id,
      { operationId: randomUUID() },
      dayAt(2),
    );

    expect(other).toBeNull();
    expect(await rowCount(t.db, 'about_me_lines')).toBe(1);
  });

  it('saves one line when two windows accept different edits of one suggestion', async () => {
    const { spark } = await oneEach();
    const edit = (text: string) =>
      acceptSuggestion(
        t.db,
        t.workspaceId,
        spark.id,
        { operationId: randomUUID(), text },
        dayAt(2),
      );

    for (let round = 0; round < 3; round += 1) {
      const results = await Promise.all([
        edit(`Lead with the worst finding ${round}`),
        edit(`Start with the top risk ${round}`),
      ]);
      const saved = results.filter((result) => result?.outcome === 'added');
      const view = await sparkMemoryView(t.db, t.workspaceId, w.juniper.id, dayAt(2));

      expect(saved).toHaveLength(1);
      expect(results.filter((result) => result === null)).toHaveLength(1);
      expect(view.lines).toHaveLength(1);

      await undoMemoryCommand(t.db, t.workspaceId, saved[0]!.operationId);
      await t.db.query(
        `UPDATE memory_suggestions SET status = 'open', decided_at = NULL, operation_id = NULL,
           saved_key_hash = NULL WHERE id = $1`,
        [spark.id],
      );
    }
  });

  it('decides nothing when the line cannot be saved, and the receipt is kept', async () => {
    const { about } = await oneEach();
    const operationId = randomUUID();
    const long = { operationId, text: 'x'.repeat(201) };

    const result = await acceptSuggestion(t.db, t.workspaceId, about.id, long, dayAt(2));

    expect(result).toMatchObject({ outcome: 'invalid', reason: 'too_long' });
    expect(await texts(dayAt(2))).toContain(about.text);
    expect(await rowCount(t.db, 'memory_operations')).toBe(1);
  });
});

describe('room for a suggestion', () => {
  it('offers a habit that found the list full once a place is free', async () => {
    const conversationId = await seedChat(t.db, mine());
    const chat = { workspaceId: t.workspaceId, conversationId };
    const lines = Array.from({ length: 21 }, (_, index) => `Always follow house rule ${index}`);
    await seedHabits(t.db, chat, lines, dayAt(0.1));
    await seedHabits(t.db, chat, [lines[0]!], dayAt(0.5));
    await review(t.db, t.workspaceId, dayAt(1));
    await review(t.db, t.workspaceId, dayAt(2));
    const full = await waiting(t.db, t.workspaceId, dayAt(2));
    expect(full).toHaveLength(20);
    expect(full.map((s) => s.text)).not.toContain(lines[20]);

    await dismissSuggestion(t.db, t.workspaceId, full[0]!.id, dayAt(2));
    await review(t.db, t.workspaceId, dayAt(3));

    expect(await texts(dayAt(3))).toContain(lines[20]);
    expect(await texts(dayAt(3))).toHaveLength(20);
  });
});

describe('the review of a day', () => {
  it('starts again the same day for what was typed after the switch went off and on', async () => {
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.9));
    expect(await review(t.db, t.workspaceId, dayAt(1))).toBe(1);

    await setMemorySuggestions(t.db, t.workspaceId, false, dayAt(1.05));
    await setMemorySuggestions(t.db, t.workspaceId, true, dayAt(1.1));
    await seedTypedChat(t.db, mine(), SEVERITY, dayAt(1.15));

    expect(await review(t.db, t.workspaceId, dayAt(1.2))).toBe(1);
    expect(await texts(dayAt(1.2))).toContain(SEVERITY.slice(0, -1));
    expect(await rowCount(t.db, 'memory_reviews')).toBe(1);
  });

  it('keeps the batches spent that day however often the switch goes off and on', async () => {
    const toggle = async (at: number) => {
      await setMemorySuggestions(t.db, t.workspaceId, false, dayAt(at));
      await setMemorySuggestions(t.db, t.workspaceId, true, dayAt(at + 0.01));
    };
    const batches = async () => (await reviewState(t.db, t.workspaceId)).batches;
    await seedTypedChat(t.db, mine(), SHORT, dayAt(0.9));
    expect(await review(t.db, t.workspaceId, dayAt(1))).toBe(1);

    for (const [round, at] of [1.05, 1.1, 1.15].entries()) {
      await toggle(at);
      await seedTypedChat(t.db, mine(), `Always follow house rule ${round}`, dayAt(at + 0.02));
      expect(await review(t.db, t.workspaceId, dayAt(at + 0.03))).toBe(1);
      expect(await batches()).toBe(round + 2);
    }

    await t.db.query('UPDATE memory_review_state SET batches = $2 WHERE workspace_id = $1', [
      t.workspaceId,
      MEMORY_REVIEW_BATCHES_PER_DAY,
    ]);
    await toggle(1.2);
    await seedTypedChat(t.db, mine(), SEVERITY, dayAt(1.22));
    expect(await review(t.db, t.workspaceId, dayAt(1.23))).toBe(0);
    await toggle(1.25);
    expect(await review(t.db, t.workspaceId, dayAt(1.26))).toBe(0);
    expect(await batches()).toBe(MEMORY_REVIEW_BATCHES_PER_DAY);

    await seedTypedChat(t.db, mine(), 'Always name the owner of each risk', dayAt(1.3));
    expect(await review(t.db, t.workspaceId, dayAt(1.31))).toBe(0);
    expect(await review(t.db, t.workspaceId, dayAt(2))).toBe(1);
    expect(await batches()).toBe(1);
  });

  it('is not finished by a pass that began before the switch went off and on', async () => {
    const stale = await dueReview(t.db, t.workspaceId, dayAt(1));
    await setMemorySuggestions(t.db, t.workspaceId, false, dayAt(1.05));
    await setMemorySuggestions(t.db, t.workspaceId, true, dayAt(1.06));
    await seedTypedChat(t.db, mine(), SHORT, dayAt(1.07));

    await finishReview(t.db, t.workspaceId, stale!, dayAt(1.08));
    await recordReviewBatch(t.db, t.workspaceId, stale!, 3, dayAt(1.08));

    const { rows } = await t.db.query<{ finished_at: Date | null; chats_read: number }>(
      'SELECT finished_at, chats_read FROM memory_reviews',
    );
    expect(rows).toEqual([{ finished_at: null, chats_read: 0 }]);
    expect(await review(t.db, t.workspaceId, dayAt(1.1))).toBe(1);
    expect(await texts(dayAt(1.1))).toEqual([SHORT.slice(0, -1)]);
    const { rows: after } = await t.db.query<{ finished: boolean; chats_read: number }>(
      'SELECT finished_at IS NOT NULL AS finished, chats_read FROM memory_reviews',
    );
    expect(after).toEqual([{ finished: true, chats_read: 1 }]);
  });

  it('keeps the changes proposed that day when the switch goes off and on', async () => {
    const conversationId = await seedChat(t.db, mine());
    const chat = { workspaceId: t.workspaceId, conversationId };
    const lines = (from: number, count: number) =>
      Array.from({ length: count }, (_, index) => `Always follow house rule ${from + index}`);
    await seedHabits(t.db, chat, lines(0, 20), dayAt(0.1));
    await review(t.db, t.workspaceId, dayAt(1));
    for (const suggestion of await waiting(t.db, t.workspaceId, dayAt(1))) {
      await dismissSuggestion(t.db, t.workspaceId, suggestion.id, dayAt(1));
    }

    await setMemorySuggestions(t.db, t.workspaceId, false, dayAt(1.05));
    await setMemorySuggestions(t.db, t.workspaceId, true, dayAt(1.06));
    await seedHabits(t.db, chat, lines(100, 5), dayAt(1.1));
    await review(t.db, t.workspaceId, dayAt(1.2));

    expect(await texts(dayAt(1.2))).toEqual([]);
    expect(await rowCount(t.db, 'memory_suggestions')).toBe(20);
    await review(t.db, t.workspaceId, dayAt(2));
    expect(await texts(dayAt(2))).toHaveLength(5);
  });

  it('is not claimed when its review row cannot be written', async () => {
    const day = localDay(dayAt(1));
    await t.db.query(
      `CREATE FUNCTION refuse_review() RETURNS trigger LANGUAGE plpgsql AS
         $$ BEGIN RAISE EXCEPTION 'disk full'; END $$`,
    );
    await t.db.query(
      `CREATE TRIGGER refuse_review BEFORE INSERT ON memory_reviews
         FOR EACH ROW EXECUTE FUNCTION refuse_review()`,
    );

    try {
      await expect(claimReviewDay(t.db, t.workspaceId, day, dayAt(1))).rejects.toThrow('disk full');
      expect((await reviewState(t.db, t.workspaceId)).day).toBeNull();
    } finally {
      await t.db.query('DROP TRIGGER refuse_review ON memory_reviews');
      await t.db.query('DROP FUNCTION refuse_review()');
    }

    expect(await claimReviewDay(t.db, t.workspaceId, day, dayAt(1))).toBe(true);
    expect(await claimReviewDay(t.db, t.workspaceId, day, dayAt(1))).toBe(false);
    expect(await rowCount(t.db, 'memory_reviews')).toBe(1);
  });

  it('gives the last batch of a day to one of many claims made together', async () => {
    const day = localDay(dayAt(1));
    await claimReviewDay(t.db, t.workspaceId, day, dayAt(1));
    const { epoch } = await reviewState(t.db, t.workspaceId);
    await t.db.query('UPDATE memory_review_state SET batches = $2 WHERE workspace_id = $1', [
      t.workspaceId,
      MEMORY_REVIEW_BATCHES_PER_DAY - 1,
    ]);
    const spend = (review: { day: string; epoch: number }) =>
      withTransaction(t.db, async (client) => {
        const spent = await spendReviewBatch(client, t.workspaceId, review);
        await pause(20);
        return spent;
      });

    const spent = await Promise.all(Array.from({ length: 6 }, () => spend({ day, epoch })));

    expect(spent.filter(Boolean)).toHaveLength(1);
    expect((await reviewState(t.db, t.workspaceId)).batches).toBe(MEMORY_REVIEW_BATCHES_PER_DAY);
    await t.db.query('UPDATE memory_review_state SET batches = 0 WHERE workspace_id = $1', [
      t.workspaceId,
    ]);
    expect(await spend({ day, epoch: epoch + 1 })).toBe(false);
    expect(await spend({ day: localDay(dayAt(2)), epoch })).toBe(false);
    expect((await reviewState(t.db, t.workspaceId)).batches).toBe(0);
  });
});

describe('Undo of an About me line', () => {
  it('waits for a document save in progress and keeps the edit that save made', async () => {
    const { about } = await oneEach();
    const saved = await acceptSuggestion(
      t.db,
      t.workspaceId,
      about.id,
      { operationId: randomUUID() },
      dayAt(2),
    );
    const edited = `${about.text} in every repository`;
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const save = withTransaction(t.db, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `about-me:${t.workspaceId}`,
      ]);
      locked();
      await held;
      return replaceLines(client, t.workspaceId, [edited]);
    });
    await lockTaken;

    const undo = undoMemoryCommand(t.db, t.workspaceId, saved!.operationId);
    await pause(200);
    expect(await rowCount(t.db, 'about_me_lines')).toBe(1);
    release();

    expect(await save).toBe('saved');
    expect(await undo).toMatchObject({ outcome: 'changed' });
    expect((await listLines(t.db, t.workspaceId)).map((line) => line.text)).toEqual([edited]);
  });
});

describe('a deleted Spark', () => {
  async function jobFor(messageId: string, sparkId: string) {
    await t.db.query(
      `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, mode,
         parent_run_id, role, step_index, attempt, route, created_at, finished_at)
       SELECT $1, p.conversation_id, p.user_message_id, p.provider, 'succeeded', 'ask', p.id,
         'spark', 0, 1, $3::jsonb, p.created_at, p.finished_at
       FROM runs p WHERE p.user_message_id = $2`,
      [randomUUID(), messageId, JSON.stringify({ spark: { id: sparkId } })],
    );
  }

  it('takes its preferences with it instead of offering them for About me', async () => {
    const plain = await seedChat(t.db, mine());
    const asked = await seedTurn(t.db, plain, {
      text: 'Always cite the file and line',
      at: dayAt(1),
    });
    await jobFor(asked, w.atlas.id);
    await seedTypedChat(t.db, { ...mine(), sparkId: w.atlas.id }, SEVERITY, dayAt(1));
    const led = await seedChat(t.db, mine());
    const turn = await seedTurn(t.db, led, { text: 'Always name the owner', at: dayAt(1) });
    await t.db.query('UPDATE runs SET acting_teammate_id = $2 WHERE user_message_id = $1', [
      turn,
      w.atlas.id,
    ]);
    await seedTypedChat(t.db, mine(), SHORT, dayAt(1));

    await t.db.query('DELETE FROM teammates WHERE id = $1', [w.atlas.id]);
    await review(t.db, t.workspaceId, dayAt(2));

    expect(await texts(dayAt(2))).toEqual([SHORT.slice(0, -1)]);
  });

  it('leaves what is typed in its chat afterwards to About me', async () => {
    const { chat } = await seedTypedChat(
      t.db,
      { ...mine(), sparkId: w.atlas.id },
      SEVERITY,
      dayAt(1),
    );
    await t.db.query('DELETE FROM teammates WHERE id = $1', [w.atlas.id]);
    await t.db.query('UPDATE conversations SET spark_deleted_at = $2 WHERE id = $1', [
      chat,
      dayAt(1.5),
    ]);
    await seedTurn(t.db, chat, { text: SHORT, at: dayAt(1.6) });

    await review(t.db, t.workspaceId, dayAt(2));

    const found = await waiting(t.db, t.workspaceId, dayAt(2));
    expect(found.map((s) => [s.text, s.target.kind])).toEqual([[SHORT.slice(0, -1), 'about_me']]);
  });

  it('is left out of a preview of past chats too', async () => {
    await setMemorySuggestions(t.db, t.workspaceId, false);
    await seedTypedChat(t.db, { ...mine(), sparkId: w.atlas.id }, SEVERITY, new Date());
    await seedTypedChat(t.db, mine(), SHORT, new Date());
    await t.db.query('DELETE FROM teammates WHERE id = $1', [w.atlas.id]);

    await beginPreview(t.db, t.workspaceId);
    await drainLabels(t.db, t.workspaceId);

    const preview = await currentPreview(t.db, t.workspaceId);
    expect(preview.candidates.map((candidate) => [candidate.text, candidate.target.kind])).toEqual([
      [SHORT.slice(0, -1), 'about_me'],
    ]);
  });
});

describe('Offer them again', () => {
  it('brings back dismissed suggestions and not expired ones', async () => {
    const conversationId = await seedChat(t.db, mine());
    const chat = { workspaceId: t.workspaceId, conversationId };
    await seedHabits(t.db, chat, [SHORT, 'Always start with the result'], dayAt(0.1));
    await review(t.db, t.workspaceId, dayAt(1));
    const found = await waiting(t.db, t.workspaceId, dayAt(1));
    const dismissed = found.find((s) => s.text === 'Always start with the result')!;
    await dismissSuggestion(t.db, t.workspaceId, dismissed.id, dayAt(1));
    await review(t.db, t.workspaceId, dayAt(32));
    expect(await texts(dayAt(32))).toEqual([]);

    await offerDismissedAgain(t.db, t.workspaceId);
    await review(t.db, t.workspaceId, dayAt(33));
    await rescanSuggestions(t.db, t.workspaceId);
    await review(t.db, t.workspaceId, dayAt(34));

    expect(await texts(dayAt(34))).toEqual([dismissed.text]);
  });
});
