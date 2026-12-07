import { expect, it } from 'vitest';
import type { ChatSuggestion, ChatSuggestionsState } from '@spark-outpost/contracts';
import {
  costLine,
  evidence,
  nextCheckMs,
  outcomeLine,
  readLine,
  skillChatDraft,
} from './suggestions-text.ts';

const state: ChatSuggestionsState = {
  available: true,
  enabled: true,
  running: false,
  error: null,
  reviewed: 12,
  waiting: 1,
  outcomes: [
    { outcome: 'completed', chats: 9 },
    { outcome: 'unresolved', chats: 3 },
  ],
  suggestions: [],
  lastRun: { modelLabel: 'Haiku 5.5', provider: 'claude', finishedAt: '2026-12-07T10:00:00.000Z' },
  weekCostUsd: 0.04,
  refreshableAt: null,
};

const suggestion: ChatSuggestion = {
  id: 's1',
  kind: 'draft_skill',
  title: 'Lint before commit',
  why: 'You keep asking for the linter.',
  text: '1. Run the linter.',
  habits: 3,
  chats: [
    { conversationId: 'a', title: 'A' },
    { conversationId: 'b', title: 'B' },
  ],
  createdAt: '2026-12-07T10:00:00.000Z',
};

it('says how many chats were read and how many wait', () => {
  expect(readLine(state)).toBe('Spark has read 12 chats from the last 14 days. 1 more to read.');
  expect(readLine({ ...state, waiting: 0 })).toBe('Spark has read 12 chats from the last 14 days.');
  expect(readLine({ ...state, running: true })).toBe('Reading your chats…');
  expect(readLine({ ...state, reviewed: 0, waiting: 0 })).toContain('No chats to read yet');
});

it('lists how chats ended in plain words', () => {
  expect(outcomeLine(state)).toBe('How they ended: 9 finished, 3 left open.');
  expect(outcomeLine({ ...state, outcomes: [] })).toBeNull();
});

it('counts the messages and chats behind a suggestion', () => {
  expect(evidence(suggestion)).toBe('From 3 messages you typed in 2 chats.');
});

it('names the model and the cost of the last 7 days', () => {
  expect(costLine(state, 'Claude')).toBe('Written by Haiku 5.5 · $0.04 in the last 7 days');
  expect(costLine({ ...state, lastRun: null }, 'Claude')).toBeNull();
});

it('drafts a chat message that carries the skill text', () => {
  expect(skillChatDraft(suggestion)).toContain('"Lint before commit"');
  expect(skillChatDraft(suggestion)).toContain('1. Run the linter.');
});

it('checks again while reading and once the wait before Look again now ends', () => {
  const now = Date.parse('2026-12-07T10:00:00.000Z');
  expect(nextCheckMs({ ...state, running: true }, now)).toBe(5_000);
  expect(nextCheckMs({ ...state, refreshableAt: '2026-12-07T10:02:00.000Z' }, now)).toBe(121_000);
  expect(nextCheckMs(state, now)).toBe(false);
  expect(nextCheckMs({ ...state, enabled: false, running: true }, now)).toBe(false);
});
