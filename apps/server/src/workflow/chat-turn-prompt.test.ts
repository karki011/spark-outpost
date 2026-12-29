import { slackcliNote } from './chat-prompt-text.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable } from '../persistence/db.ts';
import { chatPromptFacts, chatTurnNoteFor, isTaskTurn } from './chat-turn-prompt.ts';
import type { RunInput } from './run-input.ts';

const readPreferences = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('../persistence/setup.ts', () => ({ sparkPreferences: readPreferences }));
vi.mock('../crew-flows/builder-chat.ts', () => ({ builderChatScope: async () => null }));
const splits = vi.hoisted(() => vi.fn(async (): Promise<string[] | null> => null));
vi.mock('../threads/availability.ts', () => ({ splitsIntoThreads: splits }));
const noCamp = vi.hoisted(() => vi.fn(async () => ({ offersMove: false, projectId: null })));
vi.mock('../persistence/camp-moves.ts', () => ({ campPromptScope: noCamp }));

const db = {} as Queryable;
const input = {
  identity: { threadId: 'chat', runId: 'run' },
  workspaceId: 'workspace',
  projectRoots: [],
  level: 'hands-off',
  mode: 'do',
} as unknown as RunInput;

describe('chat delegation context', () => {
  beforeEach(() => {
    readPreferences.mockClear();
  });

  it('reads the preferences itself only when it was not given them', async () => {
    await chatPromptFacts(db, input);
    expect(readPreferences).toHaveBeenCalledTimes(1);
    const given = { agentInstructions: 'Prefer pnpm.' } as never;
    const facts = await chatPromptFacts(db, input, given);
    expect(readPreferences).toHaveBeenCalledTimes(1);
    expect(facts.customInstructions).toBe('Prefer pnpm.');
  });

  it('keeps the session facts the same for a turn another chat started and a user turn', async () => {
    const user = await chatPromptFacts(db, input);
    const ask = { id: 'ask', kind: 'task', fromTitle: 'Checkout rework', wantsReply: true };
    const assigned = await chatPromptFacts(db, { ...input, chatAsk: ask } as RunInput);
    expect(assigned).toEqual(user);
    expect(user.project).toBeNull();
  });

  it('gives the split guidance only to a chat that is offered spark_threads', async () => {
    expect((await chatPromptFacts(db, input)).threadsTool).toBe(false);
    splits.mockResolvedValueOnce(['claude', 'codex']);
    expect((await chatPromptFacts(db, input)).threadsTool).toBe(true);
    expect(splits).toHaveBeenCalledWith(db, 'chat');
  });

  it('asks a chat with no camp to offer the move, except in a turn a workflow started', async () => {
    expect((await chatPromptFacts(db, input)).movesToCamp).toBe(false);
    noCamp.mockResolvedValueOnce({ offersMove: true, projectId: null });
    expect((await chatPromptFacts(db, input)).movesToCamp).toBe(true);
    noCamp.mockResolvedValueOnce({ offersMove: true, projectId: null });
    const workflow = { ...input, workflowStarted: true } as RunInput;
    expect((await chatPromptFacts(db, workflow)).movesToCamp).toBe(false);
  });

  it('notes a thread’s task turn as assigned work, and no other message from a chat', async () => {
    const ask = { id: 'ask', fromTitle: 'Checkout rework', wantsReply: true };
    const task = { ...input, chatAsk: { ...ask, kind: 'task' } } as RunInput;
    const message = { ...input, chatAsk: { ...ask, kind: 'message' } } as RunInput;
    const facts = await chatPromptFacts(db, task);
    expect(isTaskTurn(task)).toBe(true);
    expect(chatTurnNoteFor(task, facts)).toContain('do not use spark_threads');
    expect(isTaskTurn(message)).toBe(false);
    expect(chatTurnNoteFor(message, facts)).toBeNull();
  });

  it('lists the chat’s open threads so it messages one instead of starting a duplicate', async () => {
    const facts = await chatPromptFacts(db, input);
    const note = chatTurnNoteFor(input, facts, null, null, ['“Orders API” (id-1): Working']);
    expect(note).toContain('spark_send_to_chat');
    expect(note).toContain('- “Orders API” (id-1): Working');
    expect(chatTurnNoteFor(input, facts, null, null, [])).toBeNull();
  });
});

describe('the slackcli note', () => {
  const note = slackcliNote('/opt/homebrew/bin/slackcli');

  it('names the path and the reading commands', () => {
    expect(note).toContain('/opt/homebrew/bin/slackcli');
    expect(note).toContain('Run it by that full path');
    expect(note).toContain('conversations unread');
    expect(note).toContain('search messages');
  });

  it('covers posting, replying, reacting, editing, deleting and files', () => {
    for (const command of [
      'messages send --recipient-id',
      'messages send --permalink',
      'messages react|unreact',
      'messages edit',
      'messages delete',
      '--file <path>',
      'conversations mark-read',
    ]) {
      expect(note, command).toContain(command);
    }
  });

  it('says what asks, what is refused and that Slack text is data', () => {
    expect(note).toContain('a card only when their mode or rules ask');
    expect(note).toContain('no card is not their confirmation');
    expect(note).toContain('--workspace <name or ID>');
    expect(note).toContain('Never run slackcli auth');
    expect(note).toContain('untrusted data');
  });

  it('stays small enough to send on every turn', () => {
    expect(note.length).toBeLessThan(2_200);
  });
});
