import { describe, expect, it } from 'vitest';
import { aboutMeHeadingLevel, aboutMeRows, aboutMeUsedChars } from './about-me.ts';

describe('the rows of an About me document', () => {
  it('drops blank rows and trims the rest', () => {
    expect(aboutMeRows('  I prefer short answers  \n\n   \r\nCall me Ada\n')).toEqual([
      'I prefer short answers',
      'Call me Ada',
    ]);
    expect(aboutMeRows('')).toEqual([]);
    expect(aboutMeRows(' \n\t\n')).toEqual([]);
  });

  it('strips one leading list marker so bullets may be typed', () => {
    expect(aboutMeRows('- one\n* two\n+ three\n1. four\n12.  five')).toEqual([
      'one',
      'two',
      'three',
      'four',
      'five',
    ]);
    expect(aboutMeRows('- - nested\n-\n1.\n-dash')).toEqual(['- nested', '-dash']);
    expect(aboutMeRows('3.5 is my favourite version')).toEqual(['3.5 is my favourite version']);
  });

  it('keeps inline Markdown and headings as typed', () => {
    expect(aboutMeRows('## Git\n- Run `pnpm check` **first**')).toEqual([
      '## Git',
      'Run `pnpm check` **first**',
    ]);
    expect(aboutMeRows('- # Work')).toEqual(['# Work']);
  });
});

describe('a heading row', () => {
  it('starts with one to three hashes and a space', () => {
    expect(aboutMeHeadingLevel('# Work')).toBe(1);
    expect(aboutMeHeadingLevel('## Git')).toBe(2);
    expect(aboutMeHeadingLevel('### Commits')).toBe(3);
  });

  it('is nothing else', () => {
    for (const row of ['#### Deep', '#hashtag', '#', '## ', 'I use C# daily', 'Call me Ada']) {
      expect(aboutMeHeadingLevel(row)).toBe(0);
    }
  });
});

describe('the characters About me uses', () => {
  it('is the sum of the row lengths, headings included', () => {
    expect(aboutMeUsedChars([])).toBe(0);
    expect(aboutMeUsedChars(aboutMeRows('## Git\n- Always use pnpm\n\n'))).toBe(6 + 15);
  });
});
