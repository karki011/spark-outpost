import { describe, expect, it } from 'vitest';
import { EMPTY_DRAFT, splitText, typedLines, withSplitLine, withoutLine } from './typed-lines.ts';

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

  it('keeps every piece of a split line in the part the user chose', () => {
    const typed = draft('Push directly to production. '.repeat(9));
    const [row] = typedLines(typed);
    const split = withSplitLine(typed, { ...row!, section: 'never' }, 100);
    expect(typedLines(split).every((line) => line.section === 'never')).toBe(true);
  });
});
