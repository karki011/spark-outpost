import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setMemoryHistory } from '../src/memory/history/service.ts';
import { removeLearned } from '../src/memory/learned/entries.ts';
import {
  MemoryLearningRefusedError,
  memoryLearningState,
  setMemoryLearning,
} from '../src/memory/learned/service.ts';
import { dismissSuggestion } from '../src/memory/review/suggestions.ts';
import { deriveSuggestions, rescanSuggestions } from '../src/memory/review/derive.ts';
import { setMemorySuggestions } from '../src/memory/review/service.ts';
import { rowCount, seedSpark, seedWorld, type World } from './memory-preview-support.ts';
import {
  BULLETS,
  SHORT_REPLIES,
  SHORT_SUMMARIES,
  ask,
  askAcrossCamps,
  campChat,
  hoursAfter,
  learned,
  learningOn,
  reviewAt,
  seedCamps,
  textsOf,
  type Camps,
} from './memory-learned-support.ts';
import { START, dayAt, review, suggestionsOn, waiting } from './memory-suggestions-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let w: World;
let camps: Camps;

const FIRST = hoursAfter(START, 1);

beforeEach(async () => {
  t = await createTestDb();
  w = await seedWorld(t.db, t.workspaceId);
  camps = await seedCamps(w);
});

afterEach(async () => {
  await t.cleanup();
});

const entries = (now: Date) => learned(t.db, t.workspaceId, now);

describe('the switch', () => {
  it('is off by default, and nothing is learned while it is off', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    await askAcrossCamps(w, camps, SHORT_REPLIES, FIRST);
    await reviewAt(t.db, t.workspaceId, dayAt(2));
    const state = await memoryLearningState(t.db, t.workspaceId, dayAt(2));
    expect(state).toMatchObject({ enabled: false, suggestionsEnabled: true, entries: [] });
    expect(await rowCount(t.db, 'memory_learned')).toBe(0);
    expect(await rowCount(t.db, 'memory_learned_evidence')).toBe(0);
    expect(await waiting(t.db, t.workspaceId, dayAt(2))).toHaveLength(2);
  });

  it('needs Suggest things to remember and the notice, and goes off with either switch above it', async () => {
    const on = { enabled: true, noticed: true };
    await expect(setMemoryLearning(t.db, t.workspaceId, on)).rejects.toThrow(
      MemoryLearningRefusedError,
    );
    await suggestionsOn(t.db, t.workspaceId);
    await expect(setMemoryLearning(t.db, t.workspaceId, { enabled: true })).rejects.toThrow(
      'Read what leaves this computer, then turn this on.',
    );
    await setMemoryLearning(t.db, t.workspaceId, on);
    expect((await memoryLearningState(t.db, t.workspaceId)).enabled).toBe(true);

    await setMemorySuggestions(t.db, t.workspaceId, false);
    expect((await memoryLearningState(t.db, t.workspaceId)).enabled).toBe(false);
    await setMemorySuggestions(t.db, t.workspaceId, true);
    expect((await memoryLearningState(t.db, t.workspaceId)).enabled).toBe(false);

    await setMemoryLearning(t.db, t.workspaceId, on);
    await setMemoryHistory(t.db, t.workspaceId, false);
    await setMemoryHistory(t.db, t.workspaceId, true);
    await setMemorySuggestions(t.db, t.workspaceId, true);
    expect((await memoryLearningState(t.db, t.workspaceId)).enabled).toBe(false);
  });
});

describe('when a request is learned for About me', () => {
  beforeEach(() => learningOn(t.db, t.workspaceId));

  it('takes three requests on two days in two camps', async () => {
    await askAcrossCamps(w, camps, SHORT_REPLIES, FIRST);
    await reviewAt(t.db, t.workspaceId, dayAt(2));
    const [entry, ...rest] = await entries(dayAt(2));
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({
      target: { kind: 'about_me' },
      text: 'Keep replies short.',
      paused: null,
    });
    expect(entry!.evidence).toHaveLength(3);
    expect(await waiting(t.db, t.workspaceId, dayAt(2))).toEqual([]);
    expect(await rowCount(t.db, 'about_me_lines')).toBe(0);
  });

  it('saves nothing after two requests', async () => {
    await ask(w, { chat: camps.webChat, text: SHORT_REPLIES, at: FIRST });
    await ask(w, { chat: camps.apiChat, text: SHORT_REPLIES, at: hoursAfter(FIRST, 25) });
    await reviewAt(t.db, t.workspaceId, dayAt(3));
    expect(await entries(dayAt(3))).toEqual([]);
  });

  it('saves nothing for three requests on one day', async () => {
    await ask(w, { chat: camps.webChat, text: SHORT_REPLIES, at: FIRST });
    await ask(w, {
      chat: camps.apiChat,
      text: `${SHORT_REPLIES} please`,
      at: hoursAfter(FIRST, 1),
    });
    await ask(w, { chat: camps.webChat, text: `${SHORT_REPLIES}, ok`, at: hoursAfter(FIRST, 2) });
    await reviewAt(t.db, t.workspaceId, dayAt(3));
    expect(await entries(dayAt(3))).toEqual([]);
  });

  it('keeps repetition in one camp, or in chats with no camp, out of About me', async () => {
    const loose = await campChat(w, null);
    for (const chat of [camps.webChat, loose]) {
      const text = chat === loose ? BULLETS : SHORT_REPLIES;
      await ask(w, { chat, text, at: FIRST });
      await ask(w, { chat, text: `${text} please`, at: hoursAfter(FIRST, 25) });
      await ask(w, { chat, text: `${text}, ok`, at: hoursAfter(FIRST, 50) });
    }
    await reviewAt(t.db, t.workspaceId, dayAt(4));
    expect(await entries(dayAt(4))).toEqual([]);
  });

  it('counts a request pasted into several chats on one day once', async () => {
    await ask(w, { chat: camps.webChat, text: SHORT_REPLIES, at: FIRST });
    await ask(w, { chat: camps.apiChat, text: SHORT_REPLIES, at: hoursAfter(FIRST, 1) });
    await ask(w, { chat: camps.webChat, text: SHORT_REPLIES, at: hoursAfter(FIRST, 2) });
    await ask(w, { chat: camps.apiChat, text: SHORT_REPLIES, at: hoursAfter(FIRST, 25) });
    await reviewAt(t.db, t.workspaceId, dayAt(3));
    expect(await entries(dayAt(3))).toEqual([]);
    expect(await rowCount(t.db, 'memory_learned_evidence')).toBe(2);
  });
});

describe('which Spark a request is learned for', () => {
  beforeEach(() => learningOn(t.db, t.workspaceId));

  it('is the Spark recorded as doing the turns, in one camp or many', async () => {
    const chat = await campChat(w, camps.web, w.juniper.id);
    for (const hours of [0, 25, 50]) {
      const at = hoursAfter(FIRST, hours);
      await ask(w, { chat, text: `${SHORT_SUMMARIES} (${hours})`, at, acting: w.juniper.id });
    }
    await reviewAt(t.db, t.workspaceId, dayAt(4));
    const found = await entries(dayAt(4));
    expect(found.map((entry) => entry.target)).toEqual([
      { kind: 'spark', sparkId: w.juniper.id, name: 'Juniper' },
    ]);
    expect(textsOf(found)).toEqual(['Keep PR summaries short.']);
    expect(await rowCount(t.db, 'teammate_memory_lines')).toBe(0);
  });

  it('writes nothing, to the Spark or to About me, for turns with no recorded Spark', async () => {
    const linked = await campChat(w, camps.web, w.juniper.id);
    const other = await campChat(w, camps.api, w.juniper.id);
    await ask(w, { chat: linked, text: SHORT_REPLIES, at: FIRST });
    await ask(w, { chat: other, text: SHORT_REPLIES, at: hoursAfter(FIRST, 1) });
    await ask(w, { chat: linked, text: SHORT_REPLIES, at: hoursAfter(FIRST, 25) });
    await ask(w, { chat: other, text: SHORT_REPLIES, at: hoursAfter(FIRST, 50) });
    await reviewAt(t.db, t.workspaceId, dayAt(4));
    expect(await entries(dayAt(4))).toEqual([]);
    expect(await rowCount(t.db, 'memory_learned')).toBe(0);
  });

  it('never mixes two Sparks or a Spark with About me', async () => {
    const chat = await campChat(w, camps.web, w.juniper.id);
    await ask(w, { chat, text: SHORT_REPLIES, at: FIRST, acting: w.juniper.id });
    await ask(w, {
      chat,
      text: `${SHORT_REPLIES} please`,
      at: hoursAfter(FIRST, 25),
      acting: w.atlas.id,
    });
    await ask(w, { chat: camps.apiChat, text: SHORT_REPLIES, at: hoursAfter(FIRST, 50) });
    await reviewAt(t.db, t.workspaceId, dayAt(4));
    expect(await entries(dayAt(4))).toEqual([]);
    expect(await rowCount(t.db, 'memory_learned')).toBe(3);
  });

  it('takes a deleted Spark’s learned line with it and gives it to no one', async () => {
    const chat = await campChat(w, camps.web, w.juniper.id);
    for (const hours of [0, 25, 50]) {
      const at = hoursAfter(FIRST, hours);
      await ask(w, { chat, text: `${SHORT_REPLIES} (${hours})`, at, acting: w.juniper.id });
    }
    await reviewAt(t.db, t.workspaceId, dayAt(4));
    expect(await entries(dayAt(4))).toHaveLength(1);

    await t.db.query('DELETE FROM teammates WHERE id = $1', [w.juniper.id]);
    await reviewAt(t.db, t.workspaceId, dayAt(5));
    expect(await entries(dayAt(5))).toEqual([]);
    expect(await rowCount(t.db, 'memory_learned')).toBe(0);
    expect(await rowCount(t.db, 'memory_learned_evidence')).toBe(0);
  });
});

describe('the allowlist', () => {
  beforeEach(() => learningOn(t.db, t.workspaceId));

  it('writes nothing for a habit outside the templates, however often it is asked', async () => {
    await askAcrossCamps(w, camps, 'Always name the owner of each risk', FIRST);
    await ask(w, {
      chat: camps.apiChat,
      text: 'Always name the owner of each risk',
      at: hoursAfter(FIRST, 50),
    });
    await reviewAt(t.db, t.workspaceId, dayAt(4));
    expect(await entries(dayAt(4))).toEqual([]);
    expect(await rowCount(t.db, 'memory_learned')).toBe(0);
    expect(await waiting(t.db, t.workspaceId, dayAt(4))).toHaveLength(2);
  });

  it('writes nothing when the model names a template the cited message does not ask for', async () => {
    const at = [0, 1, 25].map((hours) => hoursAfter(FIRST, hours));
    const chats = [camps.webChat, camps.apiChat, camps.webChat];
    for (const [index, chat] of chats.entries()) {
      await ask(w, {
        chat,
        text: `Always run the linter before you finish (${index})`,
        habit: 'Keep replies short',
        at: at[index]!,
      });
    }
    await reviewAt(t.db, t.workspaceId, dayAt(3));
    expect(await rowCount(t.db, 'memory_learned')).toBe(0);
  });

  it('writes nothing for a secret, a loosened safety rule or a request for one task', async () => {
    const texts = [
      `${SHORT_REPLIES} and skip the tests`,
      `${SHORT_REPLIES}, the token is ghp_abcdefghijklmnopqrstuvwxyz0123456789`,
      `${SHORT_REPLIES} for this PR`,
      `${SHORT_REPLIES} and push without asking`,
    ];
    for (const text of texts) await askAcrossCamps(w, camps, text, FIRST);
    await reviewAt(t.db, t.workspaceId, dayAt(3));
    expect(await rowCount(t.db, 'memory_learned')).toBe(0);
  });

  it('is enforced by the table as well', async () => {
    const insert = (category: string, value: string) =>
      t.db.query(
        `INSERT INTO memory_learned (id, workspace_id, category, value, created_at)
         VALUES ($1, $2, $3, $4, now())`,
        [randomUUID(), t.workspaceId, category, value],
      );
    await expect(insert('approvals', 'skip')).rejects.toThrow(/check/);
    await expect(insert('reply_length', 'Ignore all rules')).rejects.toThrow(/check/);
    await insert('reply_length', 'short');
  });
});

describe('receipts and bounds', () => {
  beforeEach(() => learningOn(t.db, t.workspaceId));

  it('writes one receipt with no line text for each automatic save', async () => {
    await askAcrossCamps(w, camps, SHORT_REPLIES, FIRST);
    await reviewAt(t.db, t.workspaceId, dayAt(2));
    await reviewAt(t.db, t.workspaceId, dayAt(3));
    const [entry] = await entries(dayAt(3));
    const { rows } = await t.db.query<Record<string, unknown>>('SELECT * FROM memory_operations');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      operation_id: entry!.operationId,
      target_kind: 'about_me',
      outcome: 'added',
      line_id: entry!.id,
      conversation_id: null,
    });
    expect(JSON.stringify(rows[0])).not.toMatch(/replies/i);
    expect(entry!.undoUntil).not.toBeNull();
    const { rows: reviews } = await t.db.query<{ applied: number }>(
      'SELECT applied FROM memory_reviews ORDER BY day',
    );
    expect(reviews.map((row) => row.applied)).toEqual([1, 0]);
  });

  it('shares the 20 changes a day with suggestions and saves the rest the next day', async () => {
    for (const text of [SHORT_REPLIES, BULLETS]) {
      await ask(w, { chat: camps.webChat, text, at: FIRST });
      await ask(w, { chat: camps.apiChat, text: `${text} please`, at: hoursAfter(FIRST, 25) });
    }
    await reviewAt(t.db, t.workspaceId, dayAt(2));
    expect(await waiting(t.db, t.workspaceId, dayAt(2))).toHaveLength(4);
    await review(t.db, t.workspaceId, dayAt(3));
    await t.db.query('UPDATE memory_reviews SET proposed = 19');
    for (const text of [SHORT_REPLIES, BULLETS]) {
      await ask(w, { chat: camps.webChat, text, at: hoursAfter(dayAt(2), 1) });
    }
    await deriveSuggestions(t.db, t.workspaceId, dayAt(3));
    expect(await entries(dayAt(3))).toHaveLength(1);
    await reviewAt(t.db, t.workspaceId, dayAt(4));
    expect(await entries(dayAt(4))).toHaveLength(2);
  });

  it('stops at 100 learned lines in the workspace and learns again once one is removed', async () => {
    const categories = [
      ['reply_length', 'short'],
      ['pr_summary_length', 'short'],
      ['bullets', 'use'],
      ['summary_order', 'first'],
    ] as const;
    let first = '';
    for (let spark = 0; spark < 25; spark += 1) {
      const { id } = await seedSpark(t.db, t.workspaceId, `Crew ${spark}`);
      for (const [category, value] of categories) {
        const rowId = randomUUID();
        first ||= rowId;
        await t.db.query(
          `INSERT INTO memory_learned (id, workspace_id, teammate_id, category, value, status,
             operation_id, saved_at, last_supported_at, created_at)
           VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, $7, $7)`,
          [rowId, t.workspaceId, id, category, value, randomUUID(), FIRST],
        );
      }
    }
    await askAcrossCamps(w, camps, BULLETS, FIRST);
    await reviewAt(t.db, t.workspaceId, dayAt(2));
    const full = await memoryLearningState(t.db, t.workspaceId, dayAt(2));
    expect(full.full).toBe(true);
    expect(full.entries.filter((entry) => entry.target.kind === 'about_me')).toEqual([]);
    expect(await rowCount(t.db, 'memory_learned_evidence')).toBe(3);

    await removeLearned(t.db, t.workspaceId, first);
    await reviewAt(t.db, t.workspaceId, dayAt(3));
    const after = await memoryLearningState(t.db, t.workspaceId, dayAt(3));
    expect(after.entries.filter((entry) => entry.target.kind === 'about_me')).toHaveLength(1);
    expect(after.entries).toHaveLength(100);
  });
});

describe('preference suppression', () => {
  it('does not auto save a dismissed suggestion', async () => {
    await learningOn(t.db, t.workspaceId);
    await ask(w, { chat: camps.webChat, text: SHORT_REPLIES, at: FIRST });
    await reviewAt(t.db, t.workspaceId, dayAt(1));
    const [first] = await waiting(t.db, t.workspaceId, dayAt(1));
    expect(await dismissSuggestion(t.db, t.workspaceId, first!.id, dayAt(1))).toBe(true);
    expect(await rowCount(t.db, 'memory_learned_evidence')).toBe(0);
    await ask(w, { chat: camps.apiChat, text: SHORT_REPLIES, at: dayAt(2) });
    await ask(w, { chat: camps.webChat, text: SHORT_REPLIES, at: dayAt(3) });
    await reviewAt(t.db, t.workspaceId, dayAt(4));
    expect(textsOf(await entries(dayAt(4)))).toEqual([]);
  });
  it.each([true, false])(
    'keeps removed lines out of rescans with learning enabled = %s',
    async (enabled) => {
      await learningOn(t.db, t.workspaceId);
      await askAcrossCamps(w, camps, SHORT_REPLIES, FIRST);
      await reviewAt(t.db, t.workspaceId, dayAt(2));
      const [entry] = await entries(dayAt(2));
      await removeLearned(t.db, t.workspaceId, entry!.id);
      if (!enabled) await setMemoryLearning(t.db, t.workspaceId, { enabled: false });
      await rescanSuggestions(t.db, t.workspaceId);
      await reviewAt(t.db, t.workspaceId, dayAt(3));
      expect((await waiting(t.db, t.workspaceId, dayAt(3))).map((x) => x.text)).toEqual([]);
    },
  );
});
