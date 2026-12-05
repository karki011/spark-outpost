import { describe, expect, it } from 'vitest';
import type { ConversationSummary } from '@spark-outpost/contracts';
import {
  firstChoice,
  menuStep,
  nextNeeding,
  notedRecent,
  releasesSwitcher,
  stepped,
  showsCards,
  switcherChats,
  switcherKey,
  switcherStep,
  windowStart,
} from './switcher-model.ts';

const NOW = new Date('2026-12-05T15:00:00').getTime();
const TODAY = new Date('2026-12-05T09:00:00').toISOString();
const LAST_WEEK = new Date('2026-11-28T09:00:00').toISOString();

function chat(id: string, over: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id,
    title: id,
    updatedAt: LAST_WEEK,
    archivedAt: null,
    needsInput: false,
    projectIds: [],
    latestRun: null,
    attention: null,
    ...over,
  } as ConversationSummary;
}

const key = (code: string, over: Partial<KeyboardEvent> = {}) => ({
  code,
  metaKey: true,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  ...over,
});

describe('switcherStep', () => {
  it('steps forward on Command with backquote and back with Shift, on a Mac only', () => {
    expect(switcherStep(key('Backquote'), true)).toBe(1);
    expect(switcherStep(key('Backquote', { shiftKey: true }), true)).toBe(-1);
    expect(switcherStep(key('Backquote', { metaKey: false, ctrlKey: true }), false)).toBeNull();
    expect(switcherStep(key('Backquote'), false)).toBeNull();
  });

  it('reads the Mac menu commands', () => {
    expect(menuStep('switch-chat-next', true)).toBe(1);
    expect(menuStep('switch-chat-previous', true)).toBe(-1);
    expect(menuStep('toggle-sidebar', true)).toBeNull();
    expect(menuStep('switch-chat-next', false)).toBeNull();
  });

  it('leaves the terminal toggle and other chords alone', () => {
    expect(switcherStep(key('Backquote', { metaKey: false, ctrlKey: true }), true)).toBeNull();
    expect(switcherStep(key('Backquote', { altKey: true }), true)).toBeNull();
    expect(switcherStep(key('Backquote', { metaKey: false }), true)).toBeNull();
    expect(switcherStep(key('KeyK'), true)).toBeNull();
  });
});

describe('switcherKey', () => {
  it('names each key the open switcher answers', () => {
    expect(switcherKey(key('Backquote'), true)).toEqual({ kind: 'step', by: 1 });
    expect(switcherKey(key('ArrowUp'), true)).toEqual({ kind: 'step', by: -1 });
    expect(switcherKey(key('ArrowRight'), true)).toEqual({ kind: 'step', by: 1 });
    expect(switcherKey(key('ArrowLeft'), true)).toEqual({ kind: 'step', by: -1 });
    expect(switcherKey(key('Digit3'), true)).toEqual({ kind: 'row', row: 2 });
    expect(switcherKey(key('KeyN'), true)).toEqual({ kind: 'needs' });
    expect(switcherKey(key('KeyK'), true)).toEqual({ kind: 'find' });
    expect(switcherKey(key('Enter'), true)).toEqual({ kind: 'open' });
    expect(switcherKey(key('Escape'), true)).toEqual({ kind: 'close' });
  });

  it('has no row nine and ignores other keys', () => {
    expect(switcherKey(key('Digit9'), true)).toBeNull();
    expect(switcherKey(key('KeyQ'), true)).toBeNull();
  });
});

describe('releasesSwitcher', () => {
  it('ends on Command only', () => {
    expect(releasesSwitcher({ key: 'Meta' })).toBe(true);
    expect(releasesSwitcher({ key: 'Shift' })).toBe(false);
  });
});

describe('switcherChats', () => {
  it('puts the chat on screen first, then chats in the order they were last shown', () => {
    const chats = [chat('a'), chat('b'), chat('c')];
    const order = switcherChats(chats, ['c', 'b', 'a'], 'a', NOW).map((each) => each.id);
    expect(order).toEqual(['a', 'c', 'b']);
  });

  it('adds chats that work, wait or changed today after the shown ones, newest first', () => {
    const chats = [
      chat('old'),
      chat('today', { updatedAt: TODAY }),
      chat('waiting', { needsInput: true }),
      chat('running', { latestRun: { status: 'running' } as ConversationSummary['latestRun'] }),
      chat('shown'),
    ];
    const order = switcherChats(chats, ['shown'], null, NOW).map((each) => each.id);
    expect(order[0]).toBe('shown');
    expect(order).toContain('today');
    expect(order).toContain('waiting');
    expect(order).toContain('running');
    expect(order).not.toContain('old');
  });

  it('leaves archived chats out even when they were shown', () => {
    const chats = [chat('gone', { archivedAt: TODAY, updatedAt: TODAY }), chat('here')];
    expect(switcherChats(chats, ['gone', 'here'], 'here', NOW).map((each) => each.id)).toEqual([
      'here',
    ]);
  });
});

describe('moving the choice', () => {
  it('wraps in both directions', () => {
    expect(stepped(0, 1, 3)).toBe(1);
    expect(stepped(2, 1, 3)).toBe(0);
    expect(stepped(0, -1, 3)).toBe(2);
    expect(stepped(0, 1, 0)).toBe(0);
  });

  it('jumps to the next chat that needs you and stays when none does', () => {
    const chats = [chat('a'), chat('b', { needsInput: true }), chat('c'), chat('d')];
    expect(nextNeeding(chats, 0)).toBe(1);
    expect(nextNeeding(chats, 1)).toBe(1);
    expect(nextNeeding(chats, 2)).toBe(1);
    expect(nextNeeding([chat('a'), chat('b')], 0)).toBe(0);
  });

  it('keeps the newest noted chat first without repeats', () => {
    expect(notedRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
  });
});

describe('firstChoice', () => {
  it('steps off the current chat, and needs a second chat to go to', () => {
    expect(firstChoice(['a', 'b', 'c'], 'a', 1)).toBe(1);
    expect(firstChoice(['a', 'b', 'c'], 'a', -1)).toBe(2);
    expect(firstChoice(['a'], 'a', 1)).toBeNull();
  });

  it('starts on the chat shown last when the current one is an unsent draft', () => {
    expect(firstChoice(['a', 'b'], 'draft', 1)).toBe(0);
    expect(firstChoice(['a', 'b'], 'draft', -1)).toBe(1);
    expect(firstChoice(['a'], 'draft', 1)).toBe(0);
    expect(firstChoice([], 'draft', 1)).toBeNull();
  });
});

describe('showsCards', () => {
  it('uses cards for up to eight chats and the list beyond', () => {
    expect(showsCards(2)).toBe(true);
    expect(showsCards(8)).toBe(true);
    expect(showsCards(9)).toBe(false);
  });
});

describe('windowStart', () => {
  it('shows the first rows until the choice passes the last one, then scrolls', () => {
    expect(windowStart(3, 5)).toBe(0);
    expect(windowStart(7, 12)).toBe(0);
    expect(windowStart(8, 12)).toBe(1);
    expect(windowStart(11, 12)).toBe(4);
  });
});
