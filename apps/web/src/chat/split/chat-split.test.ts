import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAT_LIST_PAGE, type ConversationSummary } from '@spark-outpost/contracts';
import {
  NO_SPLIT,
  closePane,
  expandPane,
  focusPane,
  leaveChat,
  openBeside,
  openThread,
  parseSplit,
  restoredSplit,
  saveSplit,
  showChat,
  showOverThread,
  type ChatSplit,
} from './chat-split.ts';

const PAIR: ChatSplit = { ...NO_SPLIT, primary: 'a', secondary: 'b', ratio: 0.5 };

function summary(id: string, archivedAt: string | null = null): ConversationSummary {
  return { id, archivedAt } as ConversationSummary;
}

describe('showChat', () => {
  it('opens the chat as the only one when there is no split', () => {
    expect(showChat(NO_SPLIT, 'a', false)).toMatchObject({ primary: 'a', secondary: null });
  });

  it('replaces the chat in the focused pane', () => {
    expect(showChat(PAIR, 'c', false)).toMatchObject({ primary: 'c', secondary: 'b' });
    const right = { ...PAIR, focus: 'secondary' as const };
    expect(showChat(right, 'c', false)).toMatchObject({ primary: 'a', secondary: 'c' });
  });

  it('focuses the pane that already shows the chat instead of showing it twice', () => {
    expect(showChat(PAIR, 'b', false)).toEqual({ ...PAIR, focus: 'secondary' });
    expect(showChat(PAIR, 'a', false)).toBe(PAIR);
  });

  it('keeps the pair for later while the window is too narrow for two chats', () => {
    expect(showChat(PAIR, 'c', true)).toEqual({ ...PAIR, primary: 'c' });
    expect(showChat(PAIR, 'b', true)).toMatchObject({ primary: 'b', secondary: null });
  });
});

describe('openBeside', () => {
  it('opens a second pane beside the chat on screen and focuses it', () => {
    expect(openBeside(NO_SPLIT, 'b', 'a')).toEqual({ ...PAIR, focus: 'secondary' });
  });

  it('replaces the pane the user is not in', () => {
    expect(openBeside(PAIR, 'c', 'a')).toMatchObject({ secondary: 'c', focus: 'secondary' });
    const right = { ...PAIR, focus: 'secondary' as const };
    expect(openBeside(right, 'c', 'a')).toMatchObject({
      primary: 'c',
      secondary: 'b',
      focus: 'primary',
    });
  });

  it('only focuses a chat that is already on screen', () => {
    expect(openBeside(NO_SPLIT, 'a', 'a')).toMatchObject({ primary: 'a', secondary: null });
    expect(openBeside(PAIR, 'b', 'a')).toEqual({ ...PAIR, focus: 'secondary' });
  });
});

describe('openThread', () => {
  const beside = { ...PAIR, primary: 'camp', secondary: 'thread', focus: 'secondary' as const };

  it('shows the thread beside its camp conversation, whatever was open before', () => {
    for (const before of [NO_SPLIT, PAIR, { ...PAIR, secondary: 'camp' }]) {
      expect(openThread(before, 'thread', 'camp', false)).toEqual(beside);
    }
  });

  it('only focuses the thread when both chats are already on screen', () => {
    const swapped = { ...PAIR, primary: 'thread', secondary: 'camp', focus: 'secondary' as const };
    expect(openThread(swapped, 'thread', 'camp', false)).toEqual({ ...swapped, focus: 'primary' });
    expect(openThread(beside, 'thread', 'camp', false)).toEqual(beside);
  });

  it('switches to a sibling in the same pane', () => {
    expect(openThread(beside, 'sibling', 'camp', false)).toEqual({
      ...beside,
      secondary: 'sibling',
    });
  });

  it('shows only the thread on a narrow window', () => {
    expect(openThread({ ...NO_SPLIT, primary: 'camp' }, 'thread', 'camp', true)).toMatchObject({
      primary: 'thread',
      secondary: null,
      focus: 'primary',
    });
  });
});

describe('showOverThread', () => {
  const beside = { ...PAIR, primary: 'camp', secondary: 'thread', focus: 'secondary' as const };
  const thread = { ...summary('thread'), parent: { id: 'camp', title: 'Camp' } };
  const chats = [summary('camp'), thread, summary('other')];

  it('replaces the camp conversation and closes its thread', () => {
    for (const narrow of [false, true]) {
      expect(showOverThread(beside, 'other', narrow, chats)).toMatchObject({
        primary: 'other',
        secondary: null,
        focus: 'primary',
      });
    }
  });

  it('only focuses a chat of the pair', () => {
    expect(showOverThread(beside, 'camp', false, chats)).toEqual({ ...beside, focus: 'primary' });
  });

  it('keeps an ordinary pair and replaces its focused chat', () => {
    expect(showOverThread(PAIR, 'c', false, [summary('a'), summary('b')])).toEqual({
      ...PAIR,
      primary: 'c',
    });
  });
});

describe('closing', () => {
  it('keeps only the pane opened full width', () => {
    expect(expandPane({ ...PAIR, focus: 'secondary' }, 'secondary')).toMatchObject({
      primary: 'b',
      secondary: null,
      focus: 'primary',
    });
    expect(expandPane(PAIR, 'primary')).toMatchObject({ primary: 'a', secondary: null });
    expect(expandPane({ ...NO_SPLIT, primary: 'a' }, 'primary')).toMatchObject({ primary: 'a' });
  });

  it('closes the second pane and keeps the first', () => {
    expect(closePane({ ...PAIR, focus: 'secondary' }, 'secondary')).toEqual({
      ...PAIR,
      secondary: null,
    });
  });

  it('keeps the other chat when the first pane closes', () => {
    expect(closePane(PAIR, 'primary')).toMatchObject({ primary: 'b', secondary: null });
  });

  it('leaves the split when either chat is archived or deleted', () => {
    expect(leaveChat(PAIR, 'b')).toMatchObject({ primary: 'a', secondary: null });
    expect(leaveChat(PAIR, 'a')).toMatchObject({ primary: 'b', secondary: null });
    expect(leaveChat(PAIR, 'c')).toBeNull();
    expect(leaveChat(NO_SPLIT, 'a')).toBeNull();
  });

  it('does not focus a pane that is not there', () => {
    expect(focusPane(NO_SPLIT, 'secondary')).toBe(NO_SPLIT);
  });
});

describe('a saved split', () => {
  it('reads back the pair, focus and divider', () => {
    expect(parseSplit({ ...PAIR, focus: 'secondary', ratio: 0.3 })).toEqual({
      ...PAIR,
      focus: 'secondary',
      ratio: 0.3,
    });
  });

  it('keeps only the divider when the pair is missing or broken', () => {
    expect(parseSplit({ ratio: 0.4 })).toEqual({ ...NO_SPLIT, ratio: 0.4 });
    expect(parseSplit({ primary: 'a', secondary: 'a', ratio: 2 })).toEqual({
      ...NO_SPLIT,
      ratio: 0.85,
    });
    expect(parseSplit({ primary: 7, secondary: 'b' })).toEqual(NO_SPLIT);
    expect(parseSplit('nonsense')).toEqual(NO_SPLIT);
  });

  it('reads back the one open chat, so a reload keeps it open', () => {
    expect(parseSplit({ primary: 'a', ratio: 0.4 })).toEqual({
      ...NO_SPLIT,
      primary: 'a',
      ratio: 0.4,
    });
    const alone = { ...NO_SPLIT, primary: 'a' };
    expect(restoredSplit(alone, [summary('b'), summary('a')])).toBe(alone);
    expect(restoredSplit(alone, [summary('b')])).toMatchObject({ primary: null });
  });

  it('drops a chat that is gone or archived since', () => {
    const chats = [summary('a'), summary('b')];
    expect(restoredSplit(PAIR, chats)).toBe(PAIR);
    expect(restoredSplit(PAIR, [summary('a')])).toMatchObject({ primary: 'a', secondary: null });
    expect(
      restoredSplit(PAIR, [summary('a'), summary('b', '2026-11-01T00:00:00.000Z')]),
    ).toMatchObject({ primary: 'a', secondary: null });
    expect(restoredSplit(PAIR, [summary('b')])).toMatchObject({ primary: 'b', secondary: null });
  });

  it('keeps a chat that may be on a later page of a full chat list', () => {
    const page = Array.from({ length: CHAT_LIST_PAGE }, (_, index) => summary(`chat-${index}`));
    expect(restoredSplit(PAIR, [summary('a'), ...page.slice(1)])).toBe(PAIR);
    const archived = [summary('a'), summary('b', '2026-11-01T00:00:00.000Z'), ...page.slice(2)];
    expect(restoredSplit(PAIR, archived)).toMatchObject({ primary: 'a', secondary: null });
  });
});

describe('the computer of each pane', () => {
  const STUDIO = 'place-studio';
  const HERE = NO_SPLIT.places.primary;

  it('is this computer unless a chat is opened from another one', () => {
    expect(showChat(NO_SPLIT, 'a', false).places).toEqual(NO_SPLIT.places);
    expect(openBeside(NO_SPLIT, 'b', 'a').places).toEqual(NO_SPLIT.places);
    expect(openThread(NO_SPLIT, 'thread', 'camp', false).places).toEqual(NO_SPLIT.places);
    expect(parseSplit({ ...PAIR, places: { primary: STUDIO, secondary: STUDIO } }).places).toEqual(
      NO_SPLIT.places,
    );
  });

  it('follows the chat into the pane it opens in', () => {
    expect(showChat(NO_SPLIT, 'r', false, STUDIO).places).toEqual({
      primary: STUDIO,
      secondary: HERE,
    });
    const beside = openBeside(PAIR, 'r', 'a', STUDIO);
    expect(beside).toMatchObject({ primary: 'a', secondary: 'r', focus: 'secondary' });
    expect(beside.places).toEqual({ primary: HERE, secondary: STUDIO });
    expect(showChat(beside, 'c', false).places).toEqual(NO_SPLIT.places);
    expect(showChat(beside, 'c', true, STUDIO).places).toEqual({
      primary: STUDIO,
      secondary: STUDIO,
    });
  });

  it('moves with the chat when the other pane closes', () => {
    const beside = openBeside(PAIR, 'r', 'a', STUDIO);
    expect(closePane(beside, 'primary')).toMatchObject({
      primary: 'r',
      secondary: null,
      places: { primary: STUDIO, secondary: HERE },
    });
    expect(closePane(beside, 'secondary').places).toEqual(NO_SPLIT.places);
    expect(expandPane(beside, 'secondary').places.primary).toBe(STUDIO);
  });
});

describe('saveSplit', () => {
  const saved = () => {
    const store = { setItem: vi.fn() };
    vi.stubGlobal('localStorage', store);
    return store.setItem;
  };

  afterEach(() => vi.unstubAllGlobals());

  it('writes what it always wrote for chats on this computer', () => {
    const written = saved();
    saveSplit({ ...PAIR, focus: 'secondary' });
    saveSplit({ ...NO_SPLIT, primary: 'a', ratio: 0.4 });
    saveSplit(NO_SPLIT);
    expect(written.mock.calls).toEqual([
      [
        'spark-outpost.chat-split',
        '{"primary":"a","secondary":"b","focus":"secondary","ratio":0.5}',
      ],
      ['spark-outpost.chat-split', '{"primary":"a","ratio":0.4}'],
      ['spark-outpost.chat-split', '{"ratio":0.5}'],
    ]);
  });

  it('leaves out a pane that shows another computer', () => {
    const written = saved();
    saveSplit(openBeside(PAIR, 'r', 'a', 'place-studio'));
    saveSplit(closePane(openBeside(PAIR, 'r', 'a', 'place-studio'), 'primary'));
    saveSplit({ ...PAIR, places: { primary: 'place-studio', secondary: NO_SPLIT.places.primary } });
    expect(written.mock.calls.map((call) => call[1])).toEqual([
      '{"primary":"a","ratio":0.5}',
      '{"ratio":0.5}',
      '{"primary":"b","ratio":0.5}',
    ]);
  });
});
