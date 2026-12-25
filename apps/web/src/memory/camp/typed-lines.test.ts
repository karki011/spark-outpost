import { describe, expect, it } from 'vitest';
import { aboutMeRows } from '@spark-outpost/contracts';
import {
  EMPTY_DRAFT,
  canSplit,
  splitText,
  typedLines,
  withSplitLine,
  withoutLine,
} from './typed-lines.ts';

const draft = (text: string) => ({ ...EMPTY_DRAFT, text });

describe('pasted lines', () => {
  it('checks each row on its own, once, with its part guessed', () => {
    const lines = typedLines(
      draft(`- Never push to main\n\n1. Run \`pnpm dev\`\nnever push to main\n${'a'.repeat(201)}`),
    );
    expect(lines.map(({ section, tooLong }) => ({ section, tooLong }))).toEqual([
      { section: 'never', tooLong: false },
      { section: 'setup', tooLong: false },
      { section: 'know', tooLong: true },
    ]);
    expect(lines[2]!.problem).toContain('200');
  });

  it('drops a saved row, however often it was typed, and keeps the others as written', () => {
    const typed = draft('- One\nTwo\none');
    const [one] = typedLines(typed);
    const left = withoutLine(typed, one!.key);
    expect(left?.text).toBe('Two');
    expect(withoutLine(left!, typedLines(left!)[0]!.key)).toBeNull();
  });

  it('splits a long row between sentences, then words, and loses none', () => {
    const long = `${'Refunds are slow. '.repeat(13).trim()} ${'word '.repeat(60).trim()}`;
    const parts = splitText(long, 200);
    expect(parts.every((part) => part.length <= 200)).toBe(true);
    expect(parts.join(' ')).toBe(long);
    const typed = draft(`Before\n${'Refunds are slow. '.repeat(13)}\nAfter`);
    const row = typedLines(typed).find((line) => line.tooLong)!;
    const split = withSplitLine(typed, row, 200);
    expect(split.text.startsWith('Before\n')).toBe(true);
    expect(split.text.endsWith('\nAfter')).toBe(true);
    expect(typedLines(split).some((line) => line.tooLong)).toBe(false);
  });

  it('splits a word longer than a line and keeps the part of a piece that starts like a list', () => {
    const [word] = typedLines(draft('界'.repeat(201)));
    expect(typedLines(withSplitLine(draft('界'.repeat(201)), word!, 200))).toHaveLength(2);
    const typed = draft(
      '- Push to production now. Skip the queue today. Ask nobody. Ship Fridays.',
    );
    const [row] = typedLines(typed);
    const split = typedLines(withSplitLine(typed, { ...row!, section: 'never' }, 50));
    expect(split.map((line) => line.section)).toEqual(['never', 'never']);
  });

  it('leaves the part of another line alone when a piece says the same', () => {
    const typed = {
      ...draft(`Refunds are slow.\n${'Refunds are slow. '.repeat(2)}`),
      sections: { [typedLines(draft('Refunds are slow.'))[0]!.key]: 'setup' as const },
    };
    const long = typedLines(typed)[1]!;
    const split = typedLines(withSplitLine(typed, { ...long, section: 'never' }, 20));
    expect(split.map((line) => line.section)).toEqual(['setup']);
  });

  it('never leaves a cut-off word that reads as a list marker', () => {
    for (const word of [`${'a'.repeat(200)}-`, `${'a'.repeat(198)}12.`]) {
      const pieces = splitText(`${word} ${'b'.repeat(150)}`, 200);
      expect(pieces.flatMap((piece) => aboutMeRows(piece))).toEqual(pieces);
      expect(pieces.every((piece) => piece.length <= 200)).toBe(true);
    }
  });

  it('leaves a line whole when a piece would be read as a list item and lose its mark', () => {
    for (const text of [
      `${'a'.repeat(200)} - ${'b'.repeat(198)}`,
      `${'a'.repeat(198)} 12. ${'c'.repeat(200)}`,
    ]) {
      const [line] = typedLines(draft(text));
      expect(canSplit(line!.text, 200)).toBe(false);
      expect(withSplitLine(draft(text), line!, 200)).toEqual(draft(text));
    }
  });

  it('reads a line named like a built-in property as any other', () => {
    const lines = typedLines(draft('constructor\n__proto__'));
    expect(lines.map(({ section, problem }) => [section, problem])).toEqual([
      ['know', null],
      ['know', null],
    ]);
  });

  it('lets a line the server refused be sent again', () => {
    const [line] = typedLines({ ...draft('One'), problems: { one: 'Full' } });
    expect(line).toMatchObject({ problem: 'Full', blocked: false });
  });

  it('keeps every piece of a split line in the part the user chose', () => {
    const typed = draft('Push directly to production. '.repeat(9));
    const [row] = typedLines(typed);
    const split = withSplitLine(typed, { ...row!, section: 'never' }, 100);
    expect(typedLines(split).every((line) => line.section === 'never')).toBe(true);
  });
});
