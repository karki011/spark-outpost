import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryLineKey } from '@spark-outpost/contracts';
import { applyMemoryCommand } from '../src/memory/command.ts';
import { removeLearned } from '../src/memory/learned/entries.ts';
import { learnedTurnNote } from '../src/memory/learned/note.ts';
import { setMemoryLearning } from '../src/memory/learned/service.ts';
import { deriveSuggestions, rescanSuggestions } from '../src/memory/review/derive.ts';
import { setMemorySuggestions } from '../src/memory/review/service.ts';
import { settleSuggestionRun } from '../src/suggestions/execute.ts';
import { advanceSuggestions } from '../src/suggestions/service.ts';
import {
  labelReply,
  rowCount,
  runningLabel,
  seedTurn,
  seedWorld,
  type World,
} from './memory-preview-support.ts';
import {
  SHORT_REPLIES,
  askAcrossCamps,
  hoursAfter,
  learned,
  learningOn,
  reviewAt,
  seedCamps,
  type Camps,
} from './memory-learned-support.ts';
import {
  START,
  dayAt,
  review,
  seedHabits,
  suggestionsOn,
  tableCounts,
} from './memory-suggestions-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const BASE = 'always keep replies short';
const GROWING = [
  'memory_learned',
  'memory_learned_evidence',
  'memory_operations',
  'memory_suppressions',
  'memory_reviews',
  'about_me_lines',
  'teammate_memory_lines',
];

let t: TestDb;
let w: World;
let camps: Camps;

beforeEach(async () => {
  t = await createTestDb();
  w = await seedWorld(t.db, t.workspaceId);
  camps = await seedCamps(w);
});

afterEach(async () => {
  await t.cleanup();
});

function variants(from: number, count: number): string[] {
  return Array.from({ length: count }, (_, offset) => {
    let bits = from + offset;
    return BASE.replace(/[a-z]/gu, (letter) => {
      const upper = bits & 1;
      bits >>>= 1;
      return upper ? letter.toUpperCase() : letter;
    });
  });
}

const turn = () => ({
  workspaceId: t.workspaceId,
  request: 'Fix the flaky test',
  spark: () => Promise.resolve(null),
});

const noteAt = (day: number) => learnedTurnNote(t.db, turn(), dayAt(day));

async function boundedNoteAt(day: number) {
  const calls = vi.spyOn(t.db, 'query');
  try {
    const note = await noteAt(day);
    expect(calls.mock.calls.length).toBeLessThanOrEqual(2);
    return note;
  } finally {
    calls.mockRestore();
  }
}

async function seedVariants(from: number, count: number, day: number): Promise<void> {
  const conversationId = Math.floor(day) % 2 === 1 ? camps.apiChat : camps.webChat;
  const chat = { workspaceId: t.workspaceId, conversationId };
  await seedHabits(t.db, chat, variants(from, count), dayAt(day));
}

describe('a year of daily reviews', () => {
  it('turns 10,000 variants of one preference into one line with at most five cited messages', async () => {
    await learningOn(t.db, t.workspaceId);
    const texts = variants(0, 10_000);
    expect(new Set(texts).size).toBe(10_000);
    expect(new Set(texts.map(memoryLineKey))).toEqual(new Set([BASE]));
    await seedVariants(0, 3_400, 0.1);
    await seedVariants(3_400, 3_300, 1.1);
    await seedVariants(6_700, 3_300, 2.1);

    await review(t.db, t.workspaceId, dayAt(3));
    await rescanSuggestions(t.db, t.workspaceId);
    await review(t.db, t.workspaceId, dayAt(4));

    const found = await learned(t.db, t.workspaceId, dayAt(4));
    expect(found.map((entry) => entry.text)).toEqual(['Keep replies short.']);
    expect(found[0]!.evidence.length).toBeLessThanOrEqual(5);
    expect(await tableCounts(t.db, GROWING)).toMatchObject({
      memory_learned: 1,
      memory_learned_evidence: 3,
      memory_operations: 1,
      memory_suppressions: 0,
      about_me_lines: 0,
    });
  }, 120_000);

  it('holds the note, the line and the stored rows steady from day 4 to day 365', async () => {
    await learningOn(t.db, t.workspaceId);
    await seedVariants(0, 40, 0.1);
    await seedVariants(40, 40, 1.1);
    await seedVariants(80, 40, 2.1);
    await review(t.db, t.workspaceId, dayAt(3));
    await review(t.db, t.workspaceId, dayAt(4));
    const dayFour = await boundedNoteAt(4);
    expect(dayFour).toContain('- Keep replies short.');
    const [first] = await learned(t.db, t.workspaceId, dayAt(4));
    const largest: Record<string, number> = {};

    for (let day = 5; day <= 365; day += 1) {
      if (day % 60 === 0) await seedVariants(day * 1_000, 200, day - 0.5);
      await review(t.db, t.workspaceId, dayAt(day));
      if (day % 30 !== 0) continue;
      expect(await noteAt(day)).toBe(dayFour);
      const counts = await tableCounts(t.db, GROWING);
      for (const [table, rows] of Object.entries(counts)) {
        largest[table] = Math.max(largest[table] ?? 0, rows);
      }
    }

    expect(await boundedNoteAt(365)).toBe(dayFour);
    const [last] = await learned(t.db, t.workspaceId, dayAt(365));
    expect(last).toMatchObject({ id: first!.id, operationId: first!.operationId, paused: null });
    expect(largest).toMatchObject({
      memory_learned: 1,
      memory_learned_evidence: 5,
      memory_operations: 1,
      memory_suppressions: 0,
      about_me_lines: 0,
      teammate_memory_lines: 0,
    });
    expect(largest.memory_reviews).toBeLessThanOrEqual(31);

    expect(await removeLearned(t.db, t.workspaceId, first!.id)).toBe(true);
    await seedVariants(0, 10_000, 365.1);
    await rescanSuggestions(t.db, t.workspaceId);
    await review(t.db, t.workspaceId, dayAt(366));
    expect(await boundedNoteAt(366)).toBe('');
    expect(await tableCounts(t.db, GROWING)).toMatchObject({
      memory_learned: 0,
      memory_learned_evidence: 0,
      memory_suppressions: 1,
    });
  }, 180_000);

  it('pauses a line with no new request for 90 days, in one catch-up, and resumes it on new ones', async () => {
    await learningOn(t.db, t.workspaceId);
    await askAcrossCamps(w, camps, SHORT_REPLIES, hoursAfter(START, 1));
    await reviewAt(t.db, t.workspaceId, dayAt(2));
    await reviewAt(t.db, t.workspaceId, dayAt(80));
    expect((await learned(t.db, t.workspaceId, dayAt(80)))[0]!.paused).toBeNull();
    expect(await noteAt(80)).toContain('Keep replies short.');

    await reviewAt(t.db, t.workspaceId, dayAt(200));
    expect((await learned(t.db, t.workspaceId, dayAt(200)))[0]!.paused).toBe('stale');
    expect(await noteAt(200)).toBe('');
    const { rows } = await t.db.query<{ status: string }>('SELECT status FROM memory_learned');
    expect(rows).toEqual([{ status: 'paused' }]);

    await askAcrossCamps(w, camps, SHORT_REPLIES, dayAt(201));
    await reviewAt(t.db, t.workspaceId, dayAt(203));
    expect((await learned(t.db, t.workspaceId, dayAt(203)))[0]!.paused).toBeNull();
    expect(await noteAt(203)).toContain('Keep replies short.');
    expect(await rowCount(t.db, 'memory_operations')).toBe(1);
  });

  it('keeps the user’s own lines past 90 days', async () => {
    await learningOn(t.db, t.workspaceId);
    await applyMemoryCommand(t.db, t.workspaceId, {
      operationId: randomUUID(),
      target: { kind: 'about_me' },
      text: 'I prefer tabs',
      origin: { conversationId: null },
    });
    await reviewAt(t.db, t.workspaceId, dayAt(2));
    await reviewAt(t.db, t.workspaceId, dayAt(400));
    expect(await rowCount(t.db, 'about_me_lines')).toBe(1);
  });
});

describe('two workers, restarts and toggles', () => {
  it('saves one line and one receipt when two workers derive together', async () => {
    await learningOn(t.db, t.workspaceId);
    await askAcrossCamps(w, camps, SHORT_REPLIES, hoursAfter(START, 1));
    await Promise.all([
      review(t.db, t.workspaceId, dayAt(2)),
      review(t.db, t.workspaceId, dayAt(2)),
      deriveSuggestions(t.db, t.workspaceId, dayAt(2)),
    ]);
    await Promise.all([
      deriveSuggestions(t.db, t.workspaceId, dayAt(2)),
      deriveSuggestions(t.db, t.workspaceId, dayAt(2)),
    ]);
    expect(await tableCounts(t.db, GROWING)).toMatchObject({
      memory_learned: 1,
      memory_learned_evidence: 3,
      memory_operations: 1,
    });
  });

  it('derives the same once more after a restart and a full rescan', async () => {
    await learningOn(t.db, t.workspaceId);
    await askAcrossCamps(w, camps, SHORT_REPLIES, hoursAfter(START, 1));
    await reviewAt(t.db, t.workspaceId, dayAt(2));
    const before = await learned(t.db, t.workspaceId, dayAt(2));
    await rescanSuggestions(t.db, t.workspaceId);
    await reviewAt(t.db, t.workspaceId, dayAt(2));
    await reviewAt(t.db, t.workspaceId, dayAt(3));
    expect(await learned(t.db, t.workspaceId, dayAt(2))).toEqual(before);
    expect(await rowCount(t.db, 'memory_operations')).toBe(1);
  });

  async function typedInBothCamps(): Promise<void> {
    await seedTurn(t.db, camps.webChat, { text: SHORT_REPLIES, at: dayAt(0.1) });
    await seedTurn(t.db, camps.apiChat, { text: `${SHORT_REPLIES} please`, at: dayAt(0.2) });
    await seedTurn(t.db, camps.webChat, { text: `${SHORT_REPLIES}, ok`, at: dayAt(1.2) });
  }

  async function answerRunning(now: Date): Promise<void> {
    for (;;) {
      const label = await runningLabel(t.db, t.workspaceId);
      if (!label) return;
      await settleSuggestionRun(t.db, label.runId, await labelReply(t.db, label.sent), null, now);
    }
  }

  it('writes nothing when the switch goes off while a read is out, and learns once it is back on', async () => {
    await learningOn(t.db, t.workspaceId);
    await typedInBothCamps();
    await advanceSuggestions(t.db, t.workspaceId, false, dayAt(2));
    expect(await runningLabel(t.db, t.workspaceId)).not.toBeNull();

    await setMemoryLearning(t.db, t.workspaceId, { enabled: false });
    await answerRunning(dayAt(2));
    expect(await rowCount(t.db, 'chat_review_habits')).toBe(3);
    expect(await rowCount(t.db, 'memory_learned')).toBe(0);

    await setMemoryLearning(t.db, t.workspaceId, { enabled: true, noticed: true });
    await deriveSuggestions(t.db, t.workspaceId, dayAt(2));
    const found = await learned(t.db, t.workspaceId, dayAt(2));
    expect(found.map((entry) => entry.text)).toEqual(['Keep replies short.']);
  });

  it('discards a read that began before Suggest things to remember went off and on', async () => {
    await learningOn(t.db, t.workspaceId);
    await typedInBothCamps();
    await advanceSuggestions(t.db, t.workspaceId, false, dayAt(2));
    const stale = await runningLabel(t.db, t.workspaceId);
    expect(stale).not.toBeNull();

    await setMemorySuggestions(t.db, t.workspaceId, false, dayAt(2));
    await suggestionsOn(t.db, t.workspaceId, dayAt(2));
    await setMemoryLearning(t.db, t.workspaceId, { enabled: true, noticed: true });
    const reply = await labelReply(t.db, stale!.sent);
    await settleSuggestionRun(t.db, stale!.runId, reply, null, dayAt(2));
    expect(await rowCount(t.db, 'chat_review_habits')).toBe(0);
    expect(await rowCount(t.db, 'memory_learned')).toBe(0);
  });
});
