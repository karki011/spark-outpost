// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFindHighlights } from './find-highlights.ts';

const painted = new Map<string, Set<Range>>();

beforeEach(() => {
  vi.stubGlobal('CSS', { highlights: painted });
  vi.stubGlobal(
    'Highlight',
    class extends Set<Range> {
      constructor(...ranges: Range[]) {
        super(ranges);
      }
    },
  );
});

afterEach(() => {
  painted.clear();
  vi.unstubAllGlobals();
});

const range = () => document.createRange();

describe('find highlights', () => {
  it('paints the current match apart from the others', () => {
    const [first, second, current] = [range(), range(), range()];
    createFindHighlights().paint([first, second], current);
    expect([...painted.get('spark-find')!]).toEqual([first, second]);
    expect([...painted.get('spark-find-current')!]).toEqual([current]);
  });

  it('drops a highlight that has nothing left to paint', () => {
    const highlights = createFindHighlights();
    highlights.paint([range()], range());
    highlights.paint([], null);
    expect(painted.size).toBe(0);
  });

  it('never clears what the other pane has painted since', () => {
    const left = createFindHighlights();
    const right = createFindHighlights();
    left.paint([range()], range());
    right.paint([range()], range());
    left.clear();
    expect(painted.size).toBe(2);
    right.clear();
    expect(painted.size).toBe(0);
  });

  it('does nothing in a browser without the Highlight API', () => {
    vi.stubGlobal('CSS', {});
    const highlights = createFindHighlights();
    highlights.paint([range()], range());
    highlights.clear();
    expect(painted.size).toBe(0);
  });
});
