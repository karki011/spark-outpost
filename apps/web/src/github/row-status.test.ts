import { describe, expect, it } from 'vitest';
import { inboxItem } from './inbox-item-fixture.ts';
import { checksTone, firstLine, rowSignals } from './row-status.ts';

const review = (state: 'running' | 'done' | 'failed') => ({
  state,
  headSha: 'abc',
  stale: false,
  posted: null,
});

describe('rowSignals', () => {
  it('joins everything that needs the user into one run', () => {
    const signals = rowSignals(
      inboxItem({ checks: 'failing', failingChecks: 3, conflict: true, review: review('done') }),
    );
    expect(signals.attention).toEqual({ tone: 'bad', text: '3 failing · conflict' });
    expect(signals.quiet).toEqual(['Reviewed']);
  });

  it('marks a conflict or a failed review alone as a warning', () => {
    expect(rowSignals(inboxItem({ conflict: true })).attention).toEqual({
      tone: 'warn',
      text: 'Conflict',
    });
    expect(rowSignals(inboxItem({ review: review('failed') }))).toEqual({
      attention: { tone: 'warn', text: 'Review failed' },
      quiet: [],
    });
    expect(rowSignals(inboxItem({ changesRequested: true })).attention).toEqual({
      tone: 'bad',
      text: 'Changes requested',
    });
  });

  it('keeps calm states as plain words and says nothing for a passing pull request', () => {
    expect(
      rowSignals(inboxItem({ checks: 'pending', review: review('running'), draft: true })),
    ).toEqual({ attention: null, quiet: ['Checks running', 'Reviewing', 'Draft'] });
    expect(rowSignals(inboxItem({ checks: 'passing' }))).toEqual({ attention: null, quiet: [] });
  });
});

describe('checksTone', () => {
  it('reads failing checks from the count too', () => {
    expect(checksTone(inboxItem({ checks: 'passing', failingChecks: 1 }))).toBe('bad');
    expect(checksTone(inboxItem({ checks: 'pending' }))).toBe('busy');
    expect(checksTone(inboxItem({ checks: null }))).toBeNull();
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
