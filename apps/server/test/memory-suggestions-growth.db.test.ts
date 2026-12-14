import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { memoryLineKey } from '@spark-outpost/contracts';
import { sessionPromptHash } from '../src/agents/acp/session-prompt.ts';
import { sparkInstructions } from '../src/agents/acp/spark-instructions.ts';
import { addLine, listLines } from '../src/about-me/store.ts';
import { applyMemoryCommand } from '../src/memory/command.ts';
import { setMemoryHistory } from '../src/memory/history/service.ts';
import { rescanSuggestions } from '../src/memory/review/derive.ts';
import { acceptSuggestion, dismissSuggestion } from '../src/memory/review/suggestions.ts';
import { withTransaction } from '../src/persistence/db.ts';
import { chatPrompt } from '../src/workflow/chat-prompt.ts';
import { chatPromptFacts } from '../src/workflow/chat-turn-prompt.ts';
import type { RunInput } from '../src/workflow/run-input.ts';
import { sparkSession } from '../src/workflow/turn-facts.ts';
import {
  SEVERITY,
  SHORT,
  rowCount,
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

const BASE = 'always keep pull request summaries short';
const GROWING = [
  'memory_suggestions',
  'memory_suggestion_evidence',
  'memory_suppressions',
  'memory_reviews',
  'about_me_lines',
  'teammate_memory_lines',
];

let t: TestDb;
let w: World;
let chats: { plain: string; juniper: string; atlas: string };

beforeEach(async () => {
  t = await createTestDb();
  w = await seedWorld(t.db, t.workspaceId);
  chats = {
    plain: await seedChat(t.db, { workspaceId: t.workspaceId }),
    juniper: await seedChat(t.db, { workspaceId: t.workspaceId, sparkId: w.juniper.id }),
    atlas: await seedChat(t.db, { workspaceId: t.workspaceId, sparkId: w.atlas.id }),
  };
  await withTransaction(t.db, (client) =>
    addLine(client, t.workspaceId, {
      text: 'I prefer tabs',
      conversationId: null,
      messageId: null,
    }),
  );
  await applyMemoryCommand(t.db, t.workspaceId, {
    operationId: randomUUID(),
    target: { kind: 'spark', sparkId: w.juniper.id, expectedName: 'Juniper' },
    text: 'Name the owner of each risk',
    origin: { conversationId: null },
  });
});

afterEach(async () => {
  await t.cleanup();
});

function variant(index: number): string {
  const letters = [...BASE].map((letter, at) =>
    letter !== ' ' && (index >> (at % 14)) & 1 ? letter.toUpperCase() : letter,
  );
  const spaced = letters.join('').replace(' ', ' '.repeat(1 + (index % 3)));
  return `${' '.repeat(index % 2)}${spaced}${['', '.', '!', '..'][index % 4]} `.padEnd(
    spaced.length + 4 + (Math.floor(index / 16_384) % 3),
  );
}

function variants(from: number, count: number): string[] {
  const made = new Set<string>();
  for (let index = from; made.size < count; index += 1) made.add(variant(index));
  return [...made];
}

function input(conversationId: string, extra: Partial<RunInput> = {}): RunInput {
  return {
    assistant: false,
    parentRunId: null,
    role: null,
    workspaceId: t.workspaceId,
    provider: 'claude',
    projectRoots: [],
    identity: { threadId: conversationId, runId: randomUUID() },
    ...extra,
  } as unknown as RunInput;
}

async function builtPrompts(): Promise<string[]> {
  const inputs = [
    input(chats.plain),
    input(chats.juniper),
    input(chats.atlas),
    input(chats.plain, { assistant: true }),
  ];
  const built: string[] = [];
  for (const one of inputs) {
    const instructions = sparkInstructions(await sparkSession(t.db, one), true, true);
    built.push(instructions, sessionPromptHash(instructions) ?? '');
    built.push(chatPrompt(await chatPromptFacts(t.db, one)));
  }
  return built;
}

async function openSessions(): Promise<number> {
  const { rows } = await t.db.query<{ open: number }>(
    'SELECT count(*)::int AS open FROM provider_sessions WHERE closed_at IS NULL',
  );
  return rows[0]!.open;
}

describe('with suggestions waiting and none accepted', () => {
  it('builds every prompt byte for byte as with memory suggestions off', async () => {
    const off = await builtPrompts();
    expect(off.join('\n')).toContain('I prefer tabs');
    expect(off.join('\n')).toContain('Name the owner of each risk');

    await suggestionsOn(t.db, t.workspaceId);
    await seedTypedChat(t.db, { workspaceId: t.workspaceId }, SHORT, dayAt(0.1));
    await seedTypedChat(
      t.db,
      { workspaceId: t.workspaceId, sparkId: w.juniper.id },
      SEVERITY,
      dayAt(0.1),
    );
    await review(t.db, t.workspaceId, dayAt(1));
    const found = await waiting(t.db, t.workspaceId, dayAt(1));
    expect(found.map((s) => s.target.kind).sort()).toEqual(['about_me', 'spark']);

    expect(await builtPrompts()).toEqual(off);
    await dismissSuggestion(t.db, t.workspaceId, found[0]!.id, dayAt(1));
    expect(await builtPrompts()).toEqual(off);
    await setMemoryHistory(t.db, t.workspaceId, false);
    expect(await builtPrompts()).toEqual(off);
  });
});

describe('a year of daily reviews', () => {
  it('turns 10,000 variants of one preference into one suggestion with five cited messages', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    const texts = variants(0, 10_000);
    expect(new Set(texts.map(memoryLineKey))).toEqual(new Set([BASE]));
    const chat = { workspaceId: t.workspaceId, conversationId: chats.plain };
    await seedHabits(t.db, chat, texts, dayAt(0.1));

    await review(t.db, t.workspaceId, dayAt(1));
    await rescanSuggestions(t.db, t.workspaceId);
    await review(t.db, t.workspaceId, dayAt(2));

    const found = await waiting(t.db, t.workspaceId, dayAt(2));
    expect(found).toHaveLength(1);
    expect(found[0]!.evidence).toHaveLength(5);
    expect(await tableCounts(t.db, GROWING)).toMatchObject({
      memory_suggestions: 1,
      memory_suggestion_evidence: 5,
      memory_suppressions: 0,
    });
  }, 60_000);

  it('holds prompts, sessions and stored rows steady from day 2 to day 365', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    const chat = { workspaceId: t.workspaceId, conversationId: chats.plain };
    await seedHabits(t.db, chat, variants(0, 600), dayAt(0.1));
    await review(t.db, t.workspaceId, dayAt(1));
    const [suggestion] = await waiting(t.db, t.workspaceId, dayAt(1));
    await acceptSuggestion(
      t.db,
      t.workspaceId,
      suggestion!.id,
      { operationId: randomUUID() },
      dayAt(1),
    );
    for (const conversationId of Object.values(chats)) {
      await t.db.query(
        `INSERT INTO provider_sessions
           (id, conversation_id, provider, agent_key, session_id, cwd, settings_hash)
         VALUES ($1, $2, 'claude', 'chat:claude', $3, '/work', 'h')`,
        [randomUUID(), conversationId, randomUUID()],
      );
    }
    await review(t.db, t.workspaceId, dayAt(2));
    const dayTwo = await builtPrompts();
    const lines = await listLines(t.db, t.workspaceId);
    expect(dayTwo.join('\n')).toContain(suggestion!.text);
    const largest: Record<string, number> = {};

    for (let day = 3; day <= 365; day += 1) {
      if (day % 60 === 0) await seedHabits(t.db, chat, variants(day * 1000, 200), dayAt(day - 0.5));
      await review(t.db, t.workspaceId, dayAt(day));
      if (day % 30 !== 0) continue;
      const counts = await tableCounts(t.db, GROWING);
      for (const [table, rows] of Object.entries(counts)) {
        largest[table] = Math.max(largest[table] ?? 0, rows);
      }
    }

    expect(await builtPrompts()).toEqual(dayTwo);
    expect(await listLines(t.db, t.workspaceId)).toEqual(lines);
    expect(await openSessions()).toBe(3);
    expect(await waiting(t.db, t.workspaceId, dayAt(365))).toEqual([]);
    expect(largest.memory_suggestions).toBeLessThanOrEqual(1);
    expect(largest.memory_suggestion_evidence).toBeLessThanOrEqual(5);
    expect(largest.memory_reviews).toBeLessThanOrEqual(31);
    expect(largest).toMatchObject({ about_me_lines: 2, teammate_memory_lines: 1 });
    expect(await rowCount(t.db, 'memory_operations')).toBe(2);
  }, 120_000);
});

describe('30 and 90 days', () => {
  it('expires a suggestion after 30 days and offers it again only after new evidence', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    const chat = { workspaceId: t.workspaceId, conversationId: chats.plain };
    await seedHabits(t.db, chat, [SHORT], dayAt(0.1));
    await review(t.db, t.workspaceId, dayAt(1));
    expect(await waiting(t.db, t.workspaceId, dayAt(30.9))).toHaveLength(1);

    expect(await waiting(t.db, t.workspaceId, dayAt(31.1))).toEqual([]);
    await review(t.db, t.workspaceId, dayAt(32));
    await rescanSuggestions(t.db, t.workspaceId);
    await review(t.db, t.workspaceId, dayAt(33));
    expect(await waiting(t.db, t.workspaceId, dayAt(33))).toEqual([]);

    await seedHabits(t.db, chat, [SHORT], dayAt(40));
    await review(t.db, t.workspaceId, dayAt(41));
    const again = await waiting(t.db, t.workspaceId, dayAt(41));
    expect(again).toHaveLength(1);
    expect(again[0]!.evidence).toHaveLength(1);
  });

  it('keeps accepted lines and dismissals past 90 days while review details go after 30', async () => {
    await suggestionsOn(t.db, t.workspaceId);
    const chat = { workspaceId: t.workspaceId, conversationId: chats.plain };
    await seedHabits(t.db, chat, [SHORT, 'Always start with the result'], dayAt(0.1));
    await review(t.db, t.workspaceId, dayAt(1));
    const found = await waiting(t.db, t.workspaceId, dayAt(1));
    const kept = found.find((s) => s.text === SHORT.slice(0, -1))!;
    const dropped = found.find((s) => s.id !== kept.id)!;
    await acceptSuggestion(t.db, t.workspaceId, kept.id, { operationId: randomUUID() }, dayAt(1));
    await dismissSuggestion(t.db, t.workspaceId, dropped.id, dayAt(1));

    for (const day of [20, 45, 70, 95]) await review(t.db, t.workspaceId, dayAt(day));
    await seedHabits(t.db, chat, ['Always start with the result'], dayAt(96));
    await rescanSuggestions(t.db, t.workspaceId);
    await review(t.db, t.workspaceId, dayAt(97));

    expect((await listLines(t.db, t.workspaceId)).map((line) => line.text)).toContain(kept.text);
    expect(await waiting(t.db, t.workspaceId, dayAt(97))).toEqual([]);
    expect(await tableCounts(t.db, GROWING)).toMatchObject({
      memory_suggestions: 0,
      memory_suppressions: 1,
      memory_reviews: 3,
    });
  });
});
