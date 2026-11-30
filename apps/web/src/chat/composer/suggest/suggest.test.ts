import { describe, expect, it } from 'vitest';
import { firstWord, suggestRest } from './suggest.ts';

const paths = ['tests/browser/sign-ins.spec.ts', 'tests/browser/signals.spec.ts'];
const phrases = [
  { text: 'Run pnpm check and fix anything it reports, then commit', count: 6 },
  { text: 'Open the settings page', count: 1 },
];

describe('suggestRest', () => {
  it('finishes a path the caret is on, in the order the search ranked them', () => {
    expect(suggestRest('Fix the flaky test in tests/browser/sign-i', paths, [])).toBe('ns.spec.ts');
  });

  it('finishes a line you typed before, keeping your own capitals', () => {
    expect(suggestRest('run pnpm check', [], phrases)).toBe(
      ' and fix anything it reports, then commit',
    );
  });

  it('prefers a path over a phrase', () => {
    expect(suggestRest('Run pnpm check tests/browser/sig', paths, phrases)).toBe('n-ins.spec.ts');
  });

  it('suggests nothing for short lines, an empty draft, a new line or an @ mention', () => {
    expect(suggestRest('Run', [], phrases)).toBeNull();
    expect(suggestRest('   ', paths, phrases)).toBeNull();
    expect(suggestRest('Run pnpm check\n', [], phrases)).toBeNull();
    expect(suggestRest('see @tests/bro', paths, [])).toBeNull();
  });

  it('suggests nothing once the line is complete', () => {
    expect(suggestRest('Open the settings page', [], phrases)).toBeNull();
  });
});

describe('firstWord', () => {
  it('takes one word with the space before it, or one path segment', () => {
    expect(firstWord(' and fix anything')).toBe(' and');
    expect(firstWord('browser/sign-ins.spec.ts')).toBe('browser/');
    expect(firstWord('ns.spec.ts')).toBe('ns.spec.ts');
  });
});
