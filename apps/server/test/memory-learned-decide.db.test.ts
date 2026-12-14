import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MemoryLearnedEntry } from '@spark-outpost/contracts';
import { listLines } from '../src/about-me/store.ts';
import { applyMemoryCommand, undoMemoryCommand } from '../src/memory/command.ts';
import { removeAllLearned, removeLearned } from '../src/memory/learned/entries.ts';
import { keepLearned } from '../src/memory/learned/keep.ts';
import { memoryLearningState, setMemoryLearning } from '../src/memory/learned/service.ts';
import { rescanSuggestions } from '../src/memory/review/derive.ts';
import { rowCount, seedWorld, type World } from './memory-preview-support.ts';
import {
  BULLETS,
  DETAILED_REPLIES,
  SHORT_REPLIES,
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
import { START, dayAt } from './memory-suggestions-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let w: World;
let camps: Camps;
let entry: MemoryLearnedEntry;

const FIRST = hoursAfter(START, 1);
const entries = (now: Date) => learned(t.db, t.workspaceId, now);

beforeEach(async () => {
  t = await createTestDb();
  w = await seedWorld(t.db, t.workspaceId);
  camps = await seedCamps(w);
  await learningOn(t.db, t.workspaceId);
  await askAcrossCamps(w, camps, SHORT_REPLIES, FIRST);
  await reviewAt(t.db, t.workspaceId, dayAt(2));
  [entry] = (await entries(dayAt(2))) as [MemoryLearnedEntry];
});

afterEach(async () => {
  await t.cleanup();
});

async function askAgainAndRescan(day: number): Promise<void> {
  await askAcrossCamps(w, camps, `${SHORT_REPLIES} from now on`, dayAt(day));
  await rescanSuggestions(t.db, t.workspaceId);
  await reviewAt(t.db, t.workspaceId, dayAt(day + 2));
}

async function suppressions() {
  const { rows } = await t.db.query<{ reason: string; key_hash: string }>(
    'SELECT reason, key_hash FROM memory_suppressions ORDER BY reason',
  );
  return rows;
}

describe('Undo', () => {
  it('removes the learned line through its receipt and it is not learned again', async () => {
    const undone = await undoMemoryCommand(t.db, t.workspaceId, entry.operationId!);
    expect(undone?.outcome).toBe('undone');
    expect(await entries(dayAt(2))).toEqual([]);
    const held = await suppressions();
    expect(held.map((row) => row.reason)).toEqual(['undone']);
    expect(held[0]!.key_hash).toMatch(/^[0-9a-f]{64}$/);

    await askAgainAndRescan(3);
    expect(await entries(dayAt(5))).toEqual([]);
    expect(await rowCount(t.db, 'memory_learned')).toBe(0);
    const again = await undoMemoryCommand(t.db, t.workspaceId, entry.operationId!);
    expect(again?.outcome).toBe('already_undone');
  });

  it('is refused after 30 days and the line stays', async () => {
    await t.db.query(`UPDATE memory_operations SET created_at = now() - interval '31 days'`);
    const late = await undoMemoryCommand(t.db, t.workspaceId, entry.operationId!);
    expect(late?.outcome).toBe('expired');
    expect(textsOf(await entries(dayAt(2)))).toEqual(['Keep replies short.']);
  });
});

describe('Remove', () => {
  it('forgets the line for good, across a full rescan and newer requests', async () => {
    expect(await removeLearned(t.db, t.workspaceId, entry.id)).toBe(true);
    expect(await removeLearned(t.db, t.workspaceId, entry.id)).toBe(false);
    await askAgainAndRescan(3);
    expect(await entries(dayAt(5))).toEqual([]);
    expect((await suppressions()).map((row) => row.reason)).toEqual(['removed']);
  });

  it('lets the user save the same line themselves afterwards', async () => {
    await removeLearned(t.db, t.workspaceId, entry.id);
    const saved = await applyMemoryCommand(t.db, t.workspaceId, {
      operationId: randomUUID(),
      target: { kind: 'about_me' },
      text: 'Keep replies short.',
      origin: { conversationId: null },
    });
    expect(saved.outcome).toBe('added');
    await askAgainAndRescan(3);
    expect(await entries(dayAt(5))).toEqual([]);
    expect((await listLines(t.db, t.workspaceId)).map((line) => line.text)).toEqual([
      'Keep replies short',
    ]);
  });

  it('removes every learned line in one action and keeps them from coming back', async () => {
    await askAcrossCamps(w, camps, BULLETS, dayAt(2));
    await reviewAt(t.db, t.workspaceId, dayAt(4));
    expect(await entries(dayAt(4))).toHaveLength(2);
    expect(await removeAllLearned(t.db, t.workspaceId)).toBe(2);
    expect(await rowCount(t.db, 'memory_learned')).toBe(0);
    await askAgainAndRescan(5);
    expect(await entries(dayAt(7))).toEqual([]);
  });
});

describe('Edit', () => {
  it('makes an unchanged line the user’s own, once, and the review leaves it alone', async () => {
    const operationId = randomUUID();
    const kept = await keepLearned(t.db, t.workspaceId, entry.id, { operationId });
    expect(kept?.outcome).toBe('added');
    const again = await keepLearned(t.db, t.workspaceId, entry.id, { operationId });
    expect(again).toEqual(kept);
    expect((await listLines(t.db, t.workspaceId)).map((line) => line.text)).toEqual([
      'Keep replies short',
    ]);
    await askAgainAndRescan(3);
    expect(await entries(dayAt(5))).toEqual([]);
    expect(await rowCount(t.db, 'about_me_lines')).toBe(1);
  });

  it('saves the edited words and does not learn the original again', async () => {
    const kept = await keepLearned(t.db, t.workspaceId, entry.id, {
      operationId: randomUUID(),
      text: 'Keep replies under five lines',
    });
    expect(kept?.outcome).toBe('added');
    await askAgainAndRescan(3);
    expect(await entries(dayAt(5))).toEqual([]);
    expect((await listLines(t.db, t.workspaceId)).map((line) => line.text)).toEqual([
      'Keep replies under five lines',
    ]);
    expect((await suppressions()).map((row) => row.reason)).toEqual(['edited']);
  });

  it('leaves the learned line in place when the edit cannot be saved', async () => {
    const refused = await keepLearned(t.db, t.workspaceId, entry.id, {
      operationId: randomUUID(),
      text: 'The token is ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    });
    expect(refused?.outcome).toBe('secret');
    expect(textsOf(await entries(dayAt(2)))).toEqual(['Keep replies short.']);
    expect(await rowCount(t.db, 'about_me_lines')).toBe(0);
  });
});

describe('later evidence', () => {
  it('pauses a line the user has since asked the opposite of, and saves neither', async () => {
    await ask(w, { chat: camps.webChat, text: DETAILED_REPLIES, at: dayAt(3) });
    await reviewAt(t.db, t.workspaceId, dayAt(4));
    const [paused, ...rest] = await entries(dayAt(4));
    expect(rest).toEqual([]);
    expect(paused).toMatchObject({ text: 'Keep replies short.', paused: 'conflict' });
  });

  it('pauses a line whose chats were deleted and resumes it on new requests', async () => {
    await t.db.query('DELETE FROM conversations WHERE id = ANY($1::uuid[])', [
      [camps.webChat, camps.apiChat],
    ]);
    await reviewAt(t.db, t.workspaceId, dayAt(3));
    expect((await entries(dayAt(3))).map((found) => found.paused)).toEqual(['unsupported']);

    camps = {
      ...camps,
      webChat: await campChat(w, camps.web),
      apiChat: await campChat(w, camps.api),
    };
    await askAcrossCamps(w, camps, SHORT_REPLIES, dayAt(4));
    await reviewAt(t.db, t.workspaceId, dayAt(6));
    const [back] = await entries(dayAt(6));
    expect(back).toMatchObject({ id: entry.id, paused: null });
    expect(await rowCount(t.db, 'memory_operations')).toBe(1);
  });

  it('pauses the learned copy of a line the user saved themselves', async () => {
    await applyMemoryCommand(t.db, t.workspaceId, {
      operationId: randomUUID(),
      target: { kind: 'about_me' },
      text: 'keep replies short',
      origin: { conversationId: null },
    });
    await reviewAt(t.db, t.workspaceId, dayAt(3));
    expect((await entries(dayAt(3))).map((found) => found.paused)).toEqual(['duplicate']);
  });
});

describe('turning automatic learning off', () => {
  it('keeps learned lines, writes nothing new and learns again when turned back on', async () => {
    await setMemoryLearning(t.db, t.workspaceId, { enabled: false });
    await askAcrossCamps(w, camps, BULLETS, dayAt(2));
    await reviewAt(t.db, t.workspaceId, dayAt(4));
    const off = await memoryLearningState(t.db, t.workspaceId, dayAt(4));
    expect(off.enabled).toBe(false);
    expect(textsOf(off.entries)).toEqual(['Keep replies short.']);
    expect(await rowCount(t.db, 'memory_learned')).toBe(1);
    expect(await rowCount(t.db, 'memory_learned_evidence')).toBe(3);

    await setMemoryLearning(t.db, t.workspaceId, { enabled: true, noticed: true });
    await reviewAt(t.db, t.workspaceId, dayAt(5));
    expect(textsOf(await entries(dayAt(5)))).toEqual([
      'Keep replies short.',
      'Use bullet points for lists.',
    ]);
  });
});
