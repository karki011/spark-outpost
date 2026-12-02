import { describe, expect, it } from 'vitest';
import { inboxItem } from './inbox-item-fixture.ts';
import { checksTone, firstLine, rowStatus, shortNames } from './row-status.ts';

const review = (state: 'running' | 'done' | 'failed') => ({
  state,
  headSha: 'abc',
  stale: false,
  posted: null,
});

describe('rowStatus', () => {
  it('puts a conflict before the review', () => {
    expect(rowStatus(inboxItem({ conflict: true, review: review('done') }))?.word).toBe('Conflict');
  });

  it('names the review when nothing blocks the merge', () => {
    expect(rowStatus(inboxItem({ review: review('failed') }))).toMatchObject({
      word: 'Review failed',
      tone: 'warn',
    });
    expect(rowStatus(inboxItem({ review: review('running'), draft: true }))?.word).toBe(
      'Reviewing',
    );
  });

  it('marks a draft with no review and says nothing for a plain pull request', () => {
    expect(rowStatus(inboxItem({ draft: true }))?.word).toBe('Draft');
    expect(rowStatus(inboxItem())).toBeNull();
  });
});

describe('checksTone', () => {
  it('reads failing checks from the count too', () => {
    expect(checksTone(inboxItem({ checks: 'passing', failingChecks: 1 }))).toBe('bad');
    expect(checksTone(inboxItem({ checks: 'pending' }))).toBe('busy');
    expect(checksTone(inboxItem({ checks: null }))).toBeNull();
  });
});

describe('shortNames', () => {
  it('shows two names and counts the rest', () => {
    expect(shortNames(['a', 'b', 'c', 'd'])).toBe('a, b +2');
    expect(shortNames(['a'])).toBe('a');
    expect(shortNames([])).toBe('No one');
  });
});

describe('firstLine', () => {
  it('skips blank lines and Markdown marks', () => {
    expect(firstLine('\n## Summary\nMore')).toBe('Summary');
    expect(firstLine('')).toBe('');
    expect(firstLine('-1 regression')).toBe('-1 regression');
    expect(firstLine('*Note* here')).toBe('*Note* here');
    expect(firstLine('> - quoted item')).toBe('quoted item');
    expect(firstLine('>5 retries')).toBe('>5 retries');
    expect(firstLine('>\n> > quoted')).toBe('quoted');
    expect(firstLine('>> nested')).toBe('nested');
  });
});
