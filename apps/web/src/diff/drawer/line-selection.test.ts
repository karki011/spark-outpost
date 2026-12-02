import { Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { linesLabel, sameSelection, selectedLines, whereLabel } from './line-selection.ts';

const doc = Text.of(['const a = 1;', '  const b = 2;', '', 'return a + b;']);
const start = (line: number) => doc.line(line).from;

describe('selectedLines', () => {
  it('takes the whole of every line the selection touches', () => {
    expect(selectedLines(doc, start(1) + 6, start(2) + 4, 'new')).toEqual({
      side: 'new',
      from: 1,
      to: 2,
      text: 'const a = 1;\n  const b = 2;',
    });
  });

  it('leaves out a last line the selection only reaches the start of', () => {
    expect(selectedLines(doc, start(1), start(2), 'new')).toMatchObject({ from: 1, to: 1 });
  });

  it('reads a selection made backwards', () => {
    expect(selectedLines(doc, start(4) + 3, start(2), 'old')).toMatchObject({
      side: 'old',
      from: 2,
      to: 4,
    });
  });

  it('is nothing for a caret or blank lines alone', () => {
    expect(selectedLines(doc, 5, 5, 'new')).toBeNull();
    expect(selectedLines(Text.of(['a', '', '', 'b']), 2, 3, 'new')).toBeNull();
  });

  it('cuts a very long selection and marks the cut', () => {
    const long = Text.of(Array.from({ length: 200 }, (_, index) => `row ${index}`));
    const picked = selectedLines(long, 0, long.length, 'new');
    expect(picked).toMatchObject({ from: 1, to: 200 });
    const lines = picked?.text.split('\n') ?? [];
    expect(lines).toHaveLength(81);
    expect(lines.at(-1)).toBe('…');
  });
});

describe('labels', () => {
  it('names one line or a range', () => {
    expect(linesLabel({ from: 18, to: 18 })).toBe('line 18');
    expect(linesLabel({ from: 43, to: 45 })).toBe('lines 43–45');
  });

  it('says when the lines are from before the change', () => {
    expect(whereLabel('src/app.ts', { side: 'new', from: 3, to: 4 })).toBe('src/app.ts, lines 3–4');
    expect(whereLabel('src/app.ts', { side: 'old', from: 7, to: 7 })).toBe(
      'src/app.ts, line 7 before the change',
    );
  });
});

describe('sameSelection', () => {
  it('compares side, lines and text', () => {
    const one = selectedLines(doc, 0, 4, 'new');
    expect(sameSelection(one, selectedLines(doc, 2, 6, 'new'))).toBe(true);
    expect(sameSelection(one, selectedLines(doc, 0, 4, 'old'))).toBe(false);
    expect(sameSelection(one, null)).toBe(false);
    expect(sameSelection(null, null)).toBe(true);
  });
});
