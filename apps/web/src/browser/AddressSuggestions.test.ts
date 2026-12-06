import { describe, expect, it } from 'vitest';
import type { BrowserHistoryEntry } from '@spark-outpost/contracts';
import { shownSuggestions, stepSuggestion } from './AddressSuggestions.tsx';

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
