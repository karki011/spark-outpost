import { describe, expect, it } from 'vitest';
import type { AttentionItem, ConversationSummary } from '@spark-outpost/contracts';
import { FINISHED_SUB } from '../conversations/row-state.ts';
import { needsYouCount, reviewItems } from './working-set-model.ts';
import type { NeedItem, NeedTone } from './home-model.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const chat = (n: number, archivedAt: string | null = null) =>
  ({ id: id(n), title: `Chat ${n}`, archivedAt }) as ConversationSummary;
const need = (n: number, tone: NeedTone): NeedItem => ({
  chat: chat(n),
  tone,
  sub: `sub ${n}`,
  action: 'Open',
  provider: null,
  expression: 'happy',
});
const clean = (n: number, overrides: Partial<AttentionItem> = {}): AttentionItem => ({
  key: `pr-clean:${id(n)}:abcdef1`,
  kind: 'pr-clean',
  blocking: false,
  conversationId: id(n),
  detail: null,
  at: `2026-11-10T0${n}:00:00Z`,
  readAt: null,
  setAsideAt: null,
  dismissedAt: null,
  ...overrides,
});

describe('reviewItems', () => {
  const chats = [chat(1), chat(2), chat(3), chat(4, 'x')];

  it('lists clean pull requests first, then finished chats, once per chat', () => {
    const rows = reviewItems(
      [need(2, 'done'), need(3, 'done')],
      [clean(2), clean(1), clean(4)],
      chats,
      'h23',
    );
    expect(rows.map((row) => [row.chat.title, row.clean])).toEqual([
      ['Chat 2', true],
      ['Chat 1', true],
      ['Chat 3', false],
    ]);
    expect(rows[0]!.attentionKey).toBe(clean(2).key);
    expect(rows[2]!.attentionKey).toBeNull();
  });

  it('skips read pull requests and archived chats', () => {
    const rows = reviewItems(
      [],
      [clean(1, { readAt: '2026-11-10T09:00:00Z' }), clean(2), clean(4)],
      chats,
      'h23',
    );
    expect(rows.map((row) => row.chat.title)).toEqual(['Chat 2']);
  });

  it('says when a finished chat finished, and keeps any other line', () => {
    const finishedAt = new Date(2026, 10, 10, 10, 32).toISOString();
    const done = {
      ...need(2, 'done'),
      sub: FINISHED_SUB,
      chat: { ...chat(2), latestRun: { finishedAt } } as ConversationSummary,
    };
    const noTime = { ...need(3, 'done'), sub: FINISHED_SUB };
    const rows = reviewItems([done, noTime, need(1, 'done')], [], chats, 'h23');
    expect(rows.map((row) => row.line)).toEqual(['Finished 10:32', 'Finished', 'sub 1']);
    expect(reviewItems([done], [], chats, 'h12')[0]!.line).toBe('Finished 10:32 AM');
  });

  it('marks a finished thread that needs you, such as one that reported a blocker', () => {
    const blocked = {
      ...need(2, 'done'),
      chat: { ...chat(2), thread: { position: 0, status: 'needs_you' } } as ConversationSummary,
    };
    const rows = reviewItems([blocked, need(3, 'done')], [], chats, 'h23');
    expect(rows.map((row) => row.needsYou)).toEqual([true, false]);
  });

  it('keeps Needs you on a blocked thread whose pull request turned clean', () => {
    const blocked = {
      ...chat(1),
      thread: { position: 0, status: 'needs_you' },
    } as ConversationSummary;
    const rows = reviewItems([], [clean(1)], [blocked], 'h23');
    expect(rows.map((row) => [row.clean, row.needsYou])).toEqual([[true, true]]);
  });

  it('sorts every Needs you row first, a stopped thread included', () => {
    const stopped = {
      ...chat(2),
      thread: { position: 0, status: 'needs_you' },
      latestRun: { status: 'cancelled' },
    } as ConversationSummary;
    const rows = reviewItems([need(3, 'done')], [clean(1)], [chat(1), stopped, chat(3)], 'h23');
    expect(rows.map((row) => [row.chat.title, row.needsYou])).toEqual([
      ['Chat 2', true],
      ['Chat 1', false],
      ['Chat 3', false],
    ]);
  });

  it('counts each chat Home shows as Needs you once, for the headline', () => {
    const stopped = { chat: chat(2), needsYou: true };
    const done = { chat: chat(3), needsYou: false };
    expect(needsYouCount([], [stopped, done])).toBe(1);
    expect(needsYouCount([need(2, 'asking'), need(4, 'error')], [stopped, done])).toBe(2);
    expect(needsYouCount([], [done])).toBe(0);
    const failed = need(5, 'error');
    const readStopped = {
      chat: { ...chat(6), seenAt: 'x' } as ConversationSummary,
      needsYou: true,
    };
    expect(needsYouCount([failed], [readStopped, done])).toBe(2);
  });

  it('lists a stopped thread as Needs you · Stopped, which no finished list holds', () => {
    const stopped = {
      ...chat(2),
      thread: { position: 0, status: 'needs_you' },
      latestRun: { status: 'cancelled' },
    } as ConversationSummary;
    const rows = reviewItems([need(3, 'done')], [], [stopped, chat(3)], 'h23');
    expect(rows.map((row) => [row.chat.title, row.word, row.line])).toEqual([
      ['Chat 2', 'Needs you', 'Stopped'],
      ['Chat 3', 'Done', 'sub 3'],
    ]);
  });

  it('keeps a read thread that reported a blocker as Needs you, counted once', () => {
    const blocked = {
      ...chat(2),
      unread: false,
      thread: { position: 0, status: 'needs_you' },
      latestRun: { status: 'succeeded' },
    } as ConversationSummary;
    const rows = reviewItems([], [], [blocked, chat(3)], 'h23');
    expect(rows.map((row) => [row.chat.title, row.word, row.line, row.needsYou])).toEqual([
      ['Chat 2', 'Needs you', 'It reported a blocker.', true],
    ]);
    expect(needsYouCount([], rows)).toBe(1);
  });

  it('never repeats Needs you as the line when nothing more is known', () => {
    const waiting = {
      ...chat(2),
      thread: { position: 0, status: 'needs_you' },
      latestRun: { status: 'outcome_unknown' },
    } as ConversationSummary;
    const rows = reviewItems([], [], [waiting], 'h23');
    expect(rows.map((row) => [row.word, row.line])).toEqual([['Needs you', null]]);
  });

  it('leaves out a thread the user chose to start fresh', () => {
    const fresh = {
      ...chat(2),
      thread: { position: 0, status: 'needs_you' },
      latestRun: { status: 'outcome_unknown', interruptionChoice: 'fresh' },
    } as ConversationSummary;
    const rows = reviewItems([], [], [fresh], 'h23');
    expect(rows).toEqual([]);
    expect(needsYouCount([], rows)).toBe(0);
  });

  it('does not list a chat twice when it already waits in Needs you', () => {
    const waiting = {
      ...need(2, 'asking'),
      chat: { ...chat(2), thread: { position: 0, status: 'needs_you' } } as ConversationSummary,
    };
    const rows = reviewItems([waiting], [], [waiting.chat], 'h23');
    expect(rows).toEqual([]);
    expect(needsYouCount([waiting], rows)).toBe(1);
  });

  it('names each finished row with the word the sidebar uses', () => {
    const thread = (n: number, status: string) =>
      ({ ...need(n, 'done'), chat: { ...chat(n), thread: { position: 0, status } } }) as NeedItem;
    const rows = reviewItems(
      [thread(1, 'ready_for_review'), thread(2, 'done'), need(3, 'done')],
      [],
      chats,
      'h23',
    );
    expect(rows.map((row) => row.word)).toEqual(['Ready for review', 'Done', 'Done']);
  });
});
