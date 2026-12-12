import { describe, expect, it } from 'vitest';
import {
  findingPlace,
  findingsBySeverity,
  markedCounts,
  reviewFindingsIn,
  saysNoFindings,
} from './review-findings.ts';

describe('reviewFindingsIn', () => {
  it('reads marked findings with their place', () => {
    const findings = reviewFindingsIn(
      [
        '[High] apps/api/src/auth/session.ts:88 The old token still works.',
        '- [Medium] `apps/api/src/auth/cookies.ts:31`: The cookie has no SameSite.',
        '**[Low]** apps/api/test/rotate.test.ts:12-20 — No test covers reuse.',
        '[Critical] README.md:3, wrong command',
      ].join('\n'),
    );
    expect(findings).toEqual([
      {
        severity: 'high',
        path: 'apps/api/src/auth/session.ts',
        line: 88,
        text: 'The old token still works.',
      },
      {
        severity: 'medium',
        path: 'apps/api/src/auth/cookies.ts',
        line: 31,
        text: 'The cookie has no SameSite.',
      },
      {
        severity: 'low',
        path: 'apps/api/test/rotate.test.ts',
        line: 12,
        text: 'No test covers reuse.',
      },
      { severity: 'critical', path: 'README.md', line: 3, text: 'wrong command' },
    ]);
  });

  it('takes a path without a line and leaves plain text alone', () => {
    expect(reviewFindingsIn('[Low] docs/guide/reviews.md is out of date')).toEqual([
      { severity: 'low', path: 'docs/guide/reviews.md', line: null, text: 'is out of date' },
    ]);
    expect(reviewFindingsIn('[Medium] The retry never backs off.')).toEqual([
      { severity: 'medium', path: null, line: null, text: 'The retry never backs off.' },
    ]);
    expect(reviewFindingsIn('[Medium] e.g. the retry and/or the queue')[0]?.path).toBeNull();
    expect(reviewFindingsIn('[Medium] and/or the queue is wrong')[0]?.path).toBeNull();
  });

  it('finds nothing in an unmarked reply', () => {
    const body = 'Looks fine overall.\n\nOne note: the name could be clearer.';
    expect(reviewFindingsIn(body)).toEqual([]);
    expect(markedCounts(body)).toBeNull();
  });

  it('keeps only the marked lines of a mixed reply', () => {
    const body = 'Summary first.\n\n[High] a/b.ts:1 broken\nSome prose.\n[Low] nit\n\nResult: done';
    expect(reviewFindingsIn(body).map((finding) => finding.severity)).toEqual(['high', 'low']);
    expect(markedCounts(body)).toEqual({ critical: 0, high: 1, medium: 0, low: 1 });
  });
});

describe('counts and groups', () => {
  it('counts zero findings when the reply says so', () => {
    expect(saysNoFindings('All good.\nNo findings.\nResult: done')).toBe(true);
    expect(markedCounts('No findings.')).toEqual({ critical: 0, high: 0, medium: 0, low: 0 });
  });

  it('groups by severity, worst first, leaving out empty groups', () => {
    const groups = findingsBySeverity(reviewFindingsIn('[Low] a\n[High] b\n[Low] c'));
    expect(groups.map((group) => [group.severity, group.findings.length])).toEqual([
      ['high', 1],
      ['low', 2],
    ]);
  });

  it('writes a place as path:line', () => {
    expect(findingPlace({ path: 'a/b.ts', line: 4 })).toBe('a/b.ts:4');
    expect(findingPlace({ path: 'a/b.ts', line: null })).toBe('a/b.ts');
    expect(findingPlace({ path: null, line: null })).toBeNull();
  });
});
