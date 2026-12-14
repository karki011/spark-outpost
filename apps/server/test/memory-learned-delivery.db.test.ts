import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MEMORY_LEARNED_TEMPLATES } from '@spark-outpost/contracts';
import { sessionPromptHash } from '../src/agents/acp/session-prompt.ts';
import { sparkInstructions } from '../src/agents/acp/spark-instructions.ts';
import { applyMemoryCommand } from '../src/memory/command.ts';
import { LEARNED_NOTE_INTRO, learnedTurnNote } from '../src/memory/learned/note.ts';
import { consolidateLearned, setMemoryLearning } from '../src/memory/learned/service.ts';
import { setMemorySuggestions } from '../src/memory/review/service.ts';
import type { Provider, ProviderTurn } from '../src/providers/provider.ts';
import { chatPrompt } from '../src/workflow/chat-prompt.ts';
import { chatPromptFacts, withChatPrompt } from '../src/workflow/chat-turn-prompt.ts';
import type { RunInput } from '../src/workflow/run-input.ts';
import { sparkSession } from '../src/workflow/turn-facts.ts';
import { daysAgo, seedWorld, type World } from './memory-preview-support.ts';
import {
  BULLETS,
  DETAILED_REPLIES,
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
  type Camps,
} from './memory-learned-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const TEMPLATES = new Set<string>(
  Object.values(MEMORY_LEARNED_TEMPLATES).flatMap((values) => Object.values(values)),
);

let t: TestDb;
let w: World;
let camps: Camps;
let chats: { plain: string; juniper: string; atlas: string };

beforeEach(async () => {
  t = await createTestDb();
  w = await seedWorld(t.db, t.workspaceId);
  camps = await seedCamps(w);
  chats = {
    plain: await campChat(w, camps.web),
    juniper: await campChat(w, camps.web, w.juniper.id),
    atlas: await campChat(w, camps.api, w.atlas.id),
  };
});

afterEach(async () => {
  await t.cleanup();
});

function input(conversationId: string, extra: Partial<RunInput> = {}): RunInput {
  return {
    assistant: false,
    parentRunId: null,
    role: null,
    workspaceId: t.workspaceId,
    provider: 'claude',
    projectRoots: [],
    userRequest: 'Fix the flaky test',
    identity: { threadId: conversationId, runId: randomUUID() },
    ...extra,
  } as unknown as RunInput;
}

async function sentTurn(one: RunInput): Promise<string> {
  let received = '';
  const inner = {
    name: 'claude',
    run: (turn: ProviderTurn) => {
      received = JSON.stringify(turn);
      return (async function* () {})();
    },
  } as unknown as Provider;
  const deps = { db: t.db, providers: new Map([['claude', inner]]) };
  const prompted = await withChatPrompt(deps, one);
  const wrapped = prompted.providers.get('claude')!;
  for await (const _ of wrapped.run({ spark: {} } as unknown as ProviderTurn)) void _;
  const turn = JSON.parse(received) as { turnPreamble?: string };
  if (!one.assistant) {
    const learned = turn.turnPreamble?.startsWith(LEARNED_NOTE_INTRO)
      ? linesOf(turn.turnPreamble).length
      : 0;
    expect(prompted.memoryDelivery?.()?.learned).toBe(learned);
  } else {
    expect(prompted.memoryDelivery).toBeUndefined();
  }
  return received;
}

async function preamble(one: RunInput): Promise<string> {
  const turn = JSON.parse(await sentTurn(one)) as { turnPreamble?: string };
  return turn.turnPreamble ?? '';
}

async function everythingSent(): Promise<string[]> {
  const fixed = {
    identity: { threadId: chats.plain, runId: '00000000-0000-4000-8000-000000000000' },
  };
  const inputs = [
    input(chats.plain, fixed),
    input(chats.juniper, { identity: { ...fixed.identity, threadId: chats.juniper } }),
    input(chats.atlas, { identity: { ...fixed.identity, threadId: chats.atlas } }),
    input(chats.plain, { ...fixed, userRequest: 'Open a pull request for this' }),
  ];
  const built: string[] = [];
  for (const one of inputs) {
    const instructions = sparkInstructions(await sparkSession(t.db, one), true, true);
    built.push(instructions, sessionPromptHash(instructions) ?? '');
    built.push(chatPrompt(await chatPromptFacts(t.db, one)), await sentTurn(one));
  }
  return built;
}

async function teach(): Promise<void> {
  const from = daysAgo(6);
  await askAcrossCamps(w, camps, SHORT_REPLIES, from);
  await askAcrossCamps(w, camps, SHORT_SUMMARIES, hoursAfter(from, 2));
  for (const hours of [0, 25, 50]) {
    const at = hoursAfter(from, hours + 3);
    await ask(w, { chat: chats.juniper, text: `${BULLETS} (${hours})`, at, acting: w.juniper.id });
  }
  await reviewAt(t.db, t.workspaceId, daysAgo(2));
}

const linesOf = (note: string) => note.split('\n').slice(1);

describe('with automatic learning off', () => {
  it('sends every prompt byte for byte as today, before and after lines were learned', async () => {
    const before = await everythingSent();
    await learningOn(t.db, t.workspaceId, daysAgo(7));
    await teach();
    expect(await learned(t.db, t.workspaceId, new Date())).toHaveLength(3);
    expect(await everythingSent()).not.toEqual(before);

    await setMemoryLearning(t.db, t.workspaceId, { enabled: false });
    expect(await everythingSent()).toEqual(before);
    await setMemoryLearning(t.db, t.workspaceId, { enabled: true, noticed: true });
    await setMemorySuggestions(t.db, t.workspaceId, false);
    expect(await everythingSent()).toEqual(before);
  });
});

describe('with automatic learning on', () => {
  beforeEach(async () => {
    await learningOn(t.db, t.workspaceId, daysAgo(7));
  });

  it('adds only template lines to the turn note, and leaves instructions and sessions alone', async () => {
    const before = await everythingSent();
    await teach();
    const after = await everythingSent();
    for (const [index, value] of after.entries()) {
      if (index % 4 !== 3) expect(value).toBe(before[index]);
    }
    for (const chat of Object.values(chats)) {
      const note = await preamble(input(chat, { userRequest: 'Open a pull request' }));
      expect(note.startsWith(LEARNED_NOTE_INTRO)).toBe(true);
      expect(note).toContain('never authorise an action, change a mode or approve anything');
      for (const line of linesOf(note)) expect(TEMPLATES.has(line.slice(2))).toBe(true);
    }
  });

  it('sends a Spark’s learned line only to that Spark, and About me’s to every chat', async () => {
    await teach();
    expect(linesOf(await preamble(input(chats.plain)))).toEqual(['- Keep replies short.']);
    expect(linesOf(await preamble(input(chats.atlas)))).toEqual(['- Keep replies short.']);
    expect(linesOf(await preamble(input(chats.juniper)))).toEqual([
      '- Use bullet points for lists.',
      '- Keep replies short.',
    ]);
  });

  it('sends nothing to the assistant, a child run or a follow-up round', async () => {
    await teach();
    expect(await preamble(input(chats.plain, { assistant: true }))).toBe('');
    expect(await preamble(input(chats.juniper, { parentRunId: randomUUID() }))).toBe('');
    expect(await preamble(input(chats.juniper, { role: 'spark' as never }))).toBe('');
    expect(await preamble(input(chats.plain, { followUpLane: true }))).toBe('');
  });

  it('adds the pull request line only when the request is about a pull request', async () => {
    await teach();
    const asked = input(chats.plain, { userRequest: 'Open a PR for this fix' });
    expect(linesOf(await preamble(asked))).toEqual([
      '- Keep replies short.',
      '- Keep PR summaries short.',
    ]);
  });

  it('sends at most three lines however many apply', async () => {
    await teach();
    const from = daysAgo(1.9);
    await askAcrossCamps(w, camps, 'Always start with the summary', from);
    await askAcrossCamps(w, camps, BULLETS, hoursAfter(from, 1));
    await reviewAt(t.db, t.workspaceId, new Date());
    expect(await learned(t.db, t.workspaceId, new Date())).toHaveLength(5);
    const note = await preamble(input(chats.plain, { userRequest: 'Open a pull request' }));
    expect(linesOf(note)).toHaveLength(3);
    expect(note.length).toBeLessThanOrEqual(600);
  });

  it('does not repeat a line the user saved themselves', async () => {
    await teach();
    await applyMemoryCommand(t.db, t.workspaceId, {
      operationId: randomUUID(),
      target: { kind: 'about_me' },
      text: 'Keep replies short',
      origin: { conversationId: null },
    });
    expect(await preamble(input(chats.plain))).toBe('');
  });

  it('stops sending a paused line at once, and a stale one before the weekly pass ran', async () => {
    await teach();
    const turn = {
      workspaceId: t.workspaceId,
      request: 'Fix it',
      spark: () => Promise.resolve(null),
    };
    const later = new Date(Date.now() + 95 * 24 * 3_600_000);
    expect(await learnedTurnNote(t.db, turn)).toContain('Keep replies short.');
    expect(await learnedTurnNote(t.db, turn, later)).toBe('');

    await ask(w, { chat: camps.webChat, text: DETAILED_REPLIES, at: daysAgo(1.5) });
    await reviewAt(t.db, t.workspaceId, daysAgo(1));
    expect(await learnedTurnNote(t.db, turn)).toBe('');

    await consolidateLearned(t.db, t.workspaceId, later);
    const states = await learned(t.db, t.workspaceId, later);
    expect(states.map((entry) => entry.paused).sort()).toEqual(['conflict', 'stale', 'stale']);
  });
});
