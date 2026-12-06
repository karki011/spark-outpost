import { describe, expect, it } from 'vitest';
import type { BrowserHistoryEntry } from '@spark-outpost/contracts';
import {
  escapeStep,
  shownSuggestions,
  stepSuggestion,
  suggestionKey,
} from './AddressSuggestions.tsx';

describe('stepSuggestion', () => {
  it('moves down from the typed text through the list and back to the text', () => {
    expect(stepSuggestion(-1, 3, 'ArrowDown')).toBe(0);
    expect(stepSuggestion(1, 3, 'ArrowDown')).toBe(2);
    expect(stepSuggestion(2, 3, 'ArrowDown')).toBe(-1);
  });

  it('moves up from the typed text to the last row', () => {
    expect(stepSuggestion(-1, 3, 'ArrowUp')).toBe(2);
    expect(stepSuggestion(0, 3, 'ArrowUp')).toBe(-1);
  });

  it('jumps to the first and last row with Page Up and Page Down', () => {
    expect(stepSuggestion(1, 4, 'PageDown')).toBe(3);
    expect(stepSuggestion(-1, 4, 'PageUp')).toBe(0);
  });

  it('ignores other keys and an empty list', () => {
    expect(stepSuggestion(0, 3, 'Enter')).toBeNull();
    expect(stepSuggestion(-1, 0, 'ArrowDown')).toBeNull();
  });
});

describe('shownSuggestions', () => {
  it('keeps the first six history rows in order', () => {
    const entries = Array.from(
      { length: 9 },
      (_, index) => ({ url: `https://example.com/${index}` }) as BrowserHistoryEntry,
    );
    expect(shownSuggestions(entries).map((entry) => entry.url)).toEqual(
      entries.slice(0, 6).map((entry) => entry.url),
    );
    expect(shownSuggestions(entries.slice(0, 2))).toHaveLength(2);
  });
});

const press = (
  key: string,
  held: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {},
) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...held,
});

describe('suggestionKey', () => {
  it('reads Control-N and Control-P as down and up on a Mac only', () => {
    expect(suggestionKey(press('n', { ctrlKey: true }), true)).toBe('ArrowDown');
    expect(suggestionKey(press('p', { ctrlKey: true }), true)).toBe('ArrowUp');
    expect(suggestionKey(press('n', { ctrlKey: true }), false)).toBeNull();
  });

  it('leaves keys with Command, Option or Shift to the text field', () => {
    expect(suggestionKey(press('ArrowDown', { shiftKey: true }), true)).toBeNull();
    expect(suggestionKey(press('ArrowUp', { metaKey: true }), true)).toBeNull();
    expect(suggestionKey(press('ArrowDown', { altKey: true }), false)).toBeNull();
    expect(suggestionKey(press('ArrowDown'), false)).toBe('ArrowDown');
  });
});

describe('escapeStep', () => {
  it('closes the list first, then puts the page address back, then leaves the field', () => {
    expect(escapeStep(true, true)).toBe('close');
    expect(escapeStep(false, true)).toBe('revert');
    expect(escapeStep(false, false)).toBe('leave');
  });
});
