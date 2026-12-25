import { describe, expect, it } from 'vitest';
import { campSectionFor, campSentence } from './camp-section.ts';

describe('the part of a briefing a line belongs in', () => {
  it.each([
    ['Never push to main', 'never'],
    ['Don’t touch legacy/', 'never'],
    ['do not use npm', 'never'],
    ['Run `pnpm dev`', 'setup'],
    ['To test, start the mock server', 'setup'],
    ['To run the tests, start the mock server', 'setup'],
    ['Avoid default exports', 'never'],
    ['Nothing here uses Redux', 'know'],
    ['Stop the dev server before running migrations', 'know'],
    ['No tests cover billing yet', 'know'],
    ['Not every page has a test', 'know'],
    ['Running tests takes ten minutes', 'know'],
    ['Use pnpm, never npm', 'know'],
  ])('reads “%s” as %s', (text, section) => {
    expect(campSectionFor(text)).toBe(section);
  });

  it('keeps a ban a ban when the words alone would read as an instruction', () => {
    expect(campSentence('never', 'Push to main')).toBe('Never push to main');
    expect(campSentence('never', 'CI secrets in logs')).toBe('Never CI secrets in logs');
    expect(campSentence('never', 'Avoid default exports')).toBe('Avoid default exports');
    expect(campSentence('never', 'No force pushes')).toBe('No force pushes');
    expect(campSentence('know', 'Push to main')).toBe('Push to main');
  });
});
