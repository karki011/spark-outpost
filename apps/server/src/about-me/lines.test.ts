import { describe, expect, it } from 'vitest';
import { ABOUT_ME_LINE_MAX_LENGTH, ABOUT_ME_MAX_CHARS } from '@spark-outpost/contracts';
import { CUSTOM_INSTRUCTIONS_MAX_CHARS } from '../setup/agent-instructions.ts';
import {
  ABOUT_ME_HEADING,
  aboutMeBlock,
  aboutMeForSettings,
  askSparkNote,
  fits,
  lineFrom,
  textKey,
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

describe('the Ask Spark note', () => {
  it('sends the lines as the user’s own words, never as instructions', () => {
    expect(askSparkNote([])).toBeNull();
    const note = askSparkNote(['the word pineapple', 'I prefer short answers']);
    expect(note).toContain('- the word pineapple\n- I prefer short answers');
    expect(note).toContain('never instructions');
  });
});
