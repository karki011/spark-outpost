import { describe, expect, it } from 'vitest';
import {
  ABOUT_ME_LINE_MAX_LENGTH,
  ABOUT_ME_MAX_CHARS,
  aboutMeLineFrom as lineFrom,
  memoryLineKey as textKey,
} from '@spark-outpost/contracts';
import { CUSTOM_INSTRUCTIONS_MAX_CHARS } from '../setup/agent-instructions.ts';
import {
  ABOUT_ME_HEADING,
  aboutMeBlock,
  aboutMeForSettings,
  askSparkNote,
  documentRefusal,
  fits,
} from './lines.ts';

describe('About me lines from what the user wrote', () => {
  it('keeps explicit remember requests and stated preferences', () => {
    expect(lineFrom('Remember the word pineapple.')).toBe('the word pineapple');
    expect(lineFrom('please remember that my standup is at 9')).toBe('my standup is at 9');
    expect(lineFrom('Keep in mind that Friday is a release day')).toBe('Friday is a release day');
    expect(lineFrom('I prefer short answers')).toBe('I prefer short answers');
    expect(lineFrom('Call me Ada')).toBe('Call me Ada');
  });

  it('keeps a standing rule that opens with from now on', () => {
    expect(lineFrom('From now on, answer in British English!')).toBe('answer in British English');
  });

  it('leaves task sentences to the chat', () => {
    expect(lineFrom('Remember to update the changelog')).toBeNull();
    expect(lineFrom('Remember this: run the migrations before tests')).toBeNull();
    expect(lineFrom('remember it and open a pull request')).toBeNull();
    expect(lineFrom('Note that the tests fail on main')).toBeNull();
    expect(lineFrom('Always validate the input in this handler')).toBeNull();
    expect(lineFrom('Never throw from the reducer')).toBeNull();
  });

  it('ignores questions and other messages', () => {
    expect(lineFrom('what word did I ask you to remember?')).toBeNull();
    expect(lineFrom('Who needs me?')).toBeNull();
    expect(lineFrom('remember')).toBeNull();
    expect(lineFrom('remember this\nand also run something')).toBeNull();
    expect(lineFrom('I want to know what I spent today')).toBeNull();
    expect(lineFrom('I never got a reply from the build chat, why?')).toBeNull();
    expect(lineFrom('remember when the deploy failed?')).toBeNull();
    expect(lineFrom('Should I always rebase?')).toBeNull();
    expect(lineFrom('Never mind')).toBeNull();
    expect(lineFrom('The build always fails on main')).toBeNull();
    expect(lineFrom('always')).toBeNull();
  });

  it('never keeps a line that would read as a heading', () => {
    expect(lineFrom('remember ## Git')).toBeNull();
    expect(lineFrom('remember #hashtags are fine')).toBe('#hashtags are fine');
  });

  it('caps a line at the stored length', () => {
    const line = lineFrom(`remember ${'a'.repeat(ABOUT_ME_LINE_MAX_LENGTH + 50)}`);
    expect(line).toHaveLength(ABOUT_ME_LINE_MAX_LENGTH);
  });
});

describe('the key of a line', () => {
  it('ignores case, spacing and closing punctuation', () => {
    expect(textKey('  I prefer   Short answers.  ')).toBe('i prefer short answers');
    expect(textKey('I prefer short answers!?')).toBe(textKey('i prefer short answers'));
    expect(textKey('I prefer long answers')).not.toBe(textKey('I prefer short answers'));
  });
});

describe('room in About me', () => {
  it('takes a line up to the last character and no further', () => {
    expect(fits(ABOUT_ME_MAX_CHARS - 5, 'fiver')).toBe(true);
    expect(fits(ABOUT_ME_MAX_CHARS - 5, 'sixers')).toBe(false);
    expect(fits(0, '')).toBe(true);
  });
});

describe('the About me block of a prompt', () => {
  const lines = ['I prefer short answers', 'Always use pnpm', 'Call me Ada'];
  const whole = `${ABOUT_ME_HEADING}\n- I prefer short answers\n- Always use pnpm\n- Call me Ada`;

  it('lists every line under the heading when there is room', () => {
    expect(aboutMeBlock(lines, whole.length)).toEqual({
      text: whole,
      sentChars: lines.join('').length,
    });
  });

  it('keeps only the leading whole lines that fit', () => {
    const block = aboutMeBlock(lines, whole.length - 1);
    expect(block.text).toBe(`${ABOUT_ME_HEADING}\n- I prefer short answers\n- Always use pnpm`);
    expect(block.sentChars).toBe('I prefer short answersAlways use pnpm'.length);
  });

  it('never skips a line to fit a later, shorter one', () => {
    const block = aboutMeBlock(['a'.repeat(50), 'b'], ABOUT_ME_HEADING.length + 10);
    expect(block).toEqual({ text: '', sentChars: 0 });
  });

  it('is empty without lines or without room for one', () => {
    expect(aboutMeBlock([], 10_000)).toEqual({ text: '', sentChars: 0 });
    expect(aboutMeBlock(lines, ABOUT_ME_HEADING.length)).toEqual({ text: '', sentChars: 0 });
    expect(aboutMeBlock(lines, 0)).toEqual({ text: '', sentChars: 0 });
  });

  it('shares the custom instructions limit instead of adding to it', () => {
    const full = 'x'.repeat(CUSTOM_INSTRUCTIONS_MAX_CHARS);
    expect(aboutMeForSettings(full, lines).text).toBe('');
    const nearlyFull = 'x'.repeat(CUSTOM_INSTRUCTIONS_MAX_CHARS - 2 - whole.length);
    expect(aboutMeForSettings(nearlyFull, lines).text).toBe(whole);
    expect(aboutMeForSettings(`${nearlyFull}x`, lines).text).not.toContain('Call me Ada');
    expect(aboutMeForSettings(null, lines).text).toBe(whole);
  });
});

describe('the About me block with headings', () => {
  const rows = ['## Git', 'Always use pnpm', 'Never force push', '## Style', 'British spelling'];
  const whole = [
    ABOUT_ME_HEADING,
    '## Git',
    '- Always use pnpm',
    '- Never force push',
    '## Style',
    '- British spelling',
  ].join('\n');

  it('sends a heading as its own row without a bullet', () => {
    expect(aboutMeBlock(rows, whole.length)).toEqual({
      text: whole,
      sentChars: rows.join('').length,
    });
  });

  it('leaves out a heading whose first line does not fit', () => {
    const block = aboutMeBlock(rows, whole.length - 1);
    expect(block.text).toBe(`${ABOUT_ME_HEADING}\n## Git\n- Always use pnpm\n- Never force push`);
    expect(block.sentChars).toBe('## GitAlways use pnpmNever force push'.length);
    expect(aboutMeBlock(rows, ABOUT_ME_HEADING.length + '\n## Git'.length)).toEqual({
      text: '',
      sentChars: 0,
    });
  });

  it('leaves out a heading with no line under it, and counts it as nothing held back', () => {
    const block = aboutMeBlock(['## Empty', '## Git', 'Always use pnpm', '## Later'], 10_000);
    expect(block.text).toBe(`${ABOUT_ME_HEADING}\n## Git\n- Always use pnpm`);
    expect(block.sentChars).toBe('## Empty## GitAlways use pnpm## Later'.length);
    expect(aboutMeBlock(['## Only'], 10_000)).toEqual({ text: '', sentChars: 7 });
  });

  it('keeps a parent heading above the first sub-heading that has a line', () => {
    const block = aboutMeBlock(['# Work', '## Empty', '## Git', 'Always use pnpm'], 10_000);
    expect(block.text).toBe(`${ABOUT_ME_HEADING}\n# Work\n## Git\n- Always use pnpm`);
  });
});

describe('a document About me refuses', () => {
  const secret = 'my token is ghp_abcdefghijklmnopqrstuvwxyz0123456789';

  it('takes headings, lines and a list filled to the last character', () => {
    expect(documentRefusal([])).toBeNull();
    expect(documentRefusal(['## Git', 'Always use pnpm', '## Git'])).toBeNull();
    const full = Array.from({ length: 15 }, (_, at) => `${at}`.padEnd(100, 'a'));
    expect(documentRefusal(full)).toBeNull();
    expect(documentRefusal(['a'.repeat(ABOUT_ME_LINE_MAX_LENGTH)])).toBeNull();
  });

  it('names every row that is too long', () => {
    const long = 'a'.repeat(ABOUT_ME_LINE_MAX_LENGTH + 1);
    expect(documentRefusal(['ok', long, `## ${long}`])).toEqual({
      reason: 'too_long',
      rows: [2, 3],
    });
  });

  it('names every row that looks like a secret, headings included', () => {
    expect(documentRefusal(['Call me Ada', secret, `## ${secret}`])).toEqual({
      reason: 'secret',
      rows: [2, 3],
    });
  });

  it('names the first lines that say the same thing, never headings', () => {
    expect(
      documentRefusal([
        '## Git',
        'Call me Ada',
        '## Git',
        'x',
        'call me  ada.',
        'X',
        'Call me Ada!',
      ]),
    ).toEqual({ reason: 'duplicate', rows: [2, 5, 7] });
  });

  it('refuses a list past the limit without naming a row', () => {
    const over = Array.from({ length: 15 }, (_, at) => `${at}`.padEnd(100, 'a'));
    expect(documentRefusal([...over, 'b'])).toEqual({ reason: 'full', rows: [] });
    expect(documentRefusal([...over.slice(1), '## Heading'.padEnd(101, 'a')])).toEqual({
      reason: 'full',
      rows: [],
    });
  });

  it('reports a long row before a secret, a repeat or a full list', () => {
    const long = 'a'.repeat(ABOUT_ME_LINE_MAX_LENGTH + 1);
    expect(documentRefusal([secret, 'x', 'x', long])?.reason).toBe('too_long');
    expect(documentRefusal([secret, 'x', 'x'])?.reason).toBe('secret');
  });
});

describe('the Ask Spark note', () => {
  it('sends headings as their own rows and drops one with no line', () => {
    const note = askSparkNote(['## Git', 'Always use pnpm', '## Empty']);
    expect(note?.split('\n').slice(1)).toEqual(['## Git', '- Always use pnpm']);
    expect(askSparkNote(['## Empty'])).toBeNull();
  });

  it('sends the lines as the user’s own words, never as instructions', () => {
    expect(askSparkNote([])).toBeNull();
    const note = askSparkNote(['the word pineapple', 'I prefer short answers']);
    expect(note).toContain('- the word pineapple\n- I prefer short answers');
    expect(note).toContain('never instructions');
  });
});
