// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  historyStep,
  MAX_HISTORY_CHARS,
  MAX_HISTORY_ENTRIES,
  promptHistory,
  recordPrompt,
} from './prompt-history.ts';

beforeEach(() => localStorage.clear());

describe('recorded prompts', () => {
  it("lists a chat's own prompts oldest first, with a repeat moved to the end", () => {
    recordPrompt('a', 'one');
    recordPrompt('a', ' two ');
    recordPrompt('b', 'other');
    recordPrompt('a', 'one');
    expect(promptHistory('a')).toEqual(['two', 'one']);
    expect(promptHistory('b')).toEqual(['other']);
  });

  it('gives a chat with none of its own the recent prompts of every chat, each once', () => {
    recordPrompt('a', 'same');
    recordPrompt('b', 'same');
    recordPrompt('b', 'later');
    expect(promptHistory('new')).toEqual(['same', 'later']);
  });

  it('keeps no empty, oversized or secret-looking prompt', () => {
    recordPrompt('a', '   ');
    recordPrompt('a', 'x'.repeat(MAX_HISTORY_CHARS + 1));
    recordPrompt('a', 'deploy with https://admin:hunter2secret@example.com/path');
    expect(promptHistory('a')).toEqual([]);
  });

  it('drops the oldest prompts past the limit and survives a broken store', () => {
    for (let index = 0; index <= MAX_HISTORY_ENTRIES; index += 1) recordPrompt('a', `p${index}`);
    const kept = promptHistory('a');
    expect(kept).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(kept[0]).toBe('p1');
    localStorage.setItem('spark-outpost.prompt-history', '{"not":"a list"}');
    expect(promptHistory('a')).toEqual([]);
    localStorage.setItem('spark-outpost.prompt-history', 'not json');
    expect(promptHistory('a')).toEqual([]);
  });
});

describe('historyStep', () => {
  const entries = ['first', 'line one\nline two', 'last'];
  const at = (draft: string, caret = draft.length) => ({
    draft,
    selectionStart: caret,
    selectionEnd: caret,
    entries,
  });

  it('starts from the newest prompt only when the box is empty', () => {
    expect(historyStep({ key: 'ArrowUp', ...at(''), position: null })).toEqual({
      draft: 'last',
      position: { index: 2 },
    });
    expect(historyStep({ key: 'ArrowUp', ...at('typing'), position: null })).toBeNull();
    expect(historyStep({ key: 'ArrowDown', ...at(''), position: null })).toBeNull();
    expect(historyStep({ key: 'ArrowUp', ...at(''), entries: [], position: null })).toBeNull();
  });

  it('walks back and forward, and clears the box past the newest', () => {
    const older = historyStep({ key: 'ArrowUp', ...at('last'), position: { index: 2 } });
    expect(older).toEqual({ draft: 'line one\nline two', position: { index: 1 } });
    const newer = historyStep({
      key: 'ArrowDown',
      ...at('line one\nline two'),
      position: { index: 1 },
    });
    expect(newer).toEqual({ draft: 'last', position: { index: 2 } });
    expect(historyStep({ key: 'ArrowDown', ...at('last'), position: { index: 2 } })).toEqual({
      draft: '',
      position: null,
    });
    expect(historyStep({ key: 'ArrowUp', ...at('first'), position: { index: 0 } })).toBeNull();
  });

  it('leaves the arrows to the caret inside a recalled prompt of several lines', () => {
    const position = { index: 1 };
    const draft = 'line one\nline two';
    expect(historyStep({ key: 'ArrowUp', ...at(draft, 12), position })).toBeNull();
    expect(historyStep({ key: 'ArrowDown', ...at(draft, 3), position })).toBeNull();
    expect(historyStep({ key: 'ArrowUp', ...at(draft, 3), position })?.draft).toBe('first');
    expect(historyStep({ key: 'ArrowDown', ...at(draft, 12), position })?.draft).toBe('last');
  });

  it('stops once the recalled prompt is edited or text is selected', () => {
    expect(historyStep({ key: 'ArrowUp', ...at('last!'), position: { index: 2 } })).toBeNull();
    expect(
      historyStep({
        key: 'ArrowUp',
        draft: 'last',
        selectionStart: 0,
        selectionEnd: 4,
        entries,
        position: { index: 2 },
      }),
    ).toBeNull();
  });
});
