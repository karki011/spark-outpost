import { describe, expect, it } from 'vitest';
import type { GithubInboxReviewSummary } from '@spark-outpost/contracts';
import { review, reviewStep } from './review-fixture.ts';
import {
  activityTime,
  clockText,
  nameParts,
  parsedReview,
  postedViews,
  reviewVerdict,
  reviewerFacts,
  rowStatus,
  stepView,
  tookText,
} from './review-model.ts';

const summary = (overrides: Partial<GithubInboxReviewSummary> = {}): GithubInboxReviewSummary => ({
  state: 'done',
  headSha: 'abc',
  stale: false,
  posted: null,
  counts: null,
  notChecked: 0,
  outcome: 'done',
  step: null,
  ...overrides,
});

const words = (status: ReturnType<typeof rowStatus>) =>
  status && [status.word, status.sub.map((part) => part.text).join(' · ')];

describe('a row’s review status', () => {
  it('is nothing before any review', () => {
    expect(rowStatus(null)).toBeNull();
  });

  it('names the step of a running review', () => {
    expect(words(rowStatus(summary({ state: 'queued' })))).toEqual(['Queued', '']);
    expect(
      words(rowStatus(summary({ state: 'running', outcome: null, step: { at: 2, of: 3 } }))),
    ).toEqual(['Reviewing', 'step 2 of 3']);
  });

  it('counts findings and marks critical and high ones', () => {
    const status = rowStatus(summary({ counts: { critical: 0, high: 1, medium: 2, low: 1 } }));
    expect(words(status)).toEqual(['Reviewed', '1 high · 2 medium · 1 low']);
    expect(status!.sub.map((part) => part.hot)).toEqual([true, false, false]);
  });

  it('says No findings only when the reviewer marked none', () => {
    expect(
      words(rowStatus(summary({ counts: { critical: 0, high: 0, medium: 0, low: 0 } }))),
    ).toEqual(['No findings', '']);
    expect(words(rowStatus(summary()))).toEqual(['Reviewed', '']);
  });

  it('is Partial when something was not checked, and Failed or Stopped otherwise', () => {
    expect(words(rowStatus(summary({ outcome: 'partial', notChecked: 1 })))).toEqual([
      'Partial',
      '1 not checked',
    ]);
    expect(words(rowStatus(summary({ state: 'failed', outcome: null })))).toEqual(['Failed', '']);
    expect(words(rowStatus(summary({ state: 'stopped', stale: true })))).toEqual([
      'Stopped',
      'earlier commit',
    ]);
  });
});

describe('a finished review', () => {
  const marked = [
    '[High] apps/api/src/auth/session.ts:88 The old token still works.',
    '[Medium] apps/api/src/auth/cookies.ts:31 No SameSite.',
    'Result: done',
  ].join('\n');

  it('needs changes when a critical or high finding is marked', () => {
    expect(reviewVerdict(review({ body: marked }))).toMatchObject({
      line: 'Needs changes before merging',
      chip: 'Needs changes',
      tone: 'bad',
    });
    expect(parsedReview(review({ body: marked })).counts).toEqual({
      critical: 0,
      high: 1,
      medium: 1,
      low: 0,
    });
  });

  it('is partial when a step left something unchecked', () => {
    const partial = review({
      body: '[Low] nit',
      steps: [reviewStep({ outcome: 'partial', notChecked: ['Database migration'] })],
    });
    expect(reviewVerdict(partial).chip).toBe('Partial');
    expect(parsedReview(partial).notChecked).toEqual(['Database migration']);
  });

  it('tells no findings from a reply with no marks at all', () => {
    expect(reviewVerdict(review({ body: 'No findings.\nResult: done' })).chip).toBe('No findings');
    const unmarked = review({ body: 'Looks fine to me.' });
    expect(reviewVerdict(unmarked).chip).toBe('Reviewed');
    expect(parsedReview(unmarked).marked).toBe(false);
    expect(reviewVerdict(review({ body: '[Low] a nit' })).line).toBe('Reviewed, nothing blocking');
  });

  it('names failed, stopped and unfinished reviews', () => {
    expect(reviewVerdict(review({ state: 'failed' })).chip).toBe('Failed');
    expect(reviewVerdict(review({ state: 'stopped' })).chip).toBe('Stopped');
    expect(reviewVerdict(review({ state: 'running' })).chip).toBe('Reviewing');
  });

  it('says who reviewed, in how many steps and for how long', () => {
    const done = review({ steps: [reviewStep(), reviewStep({ stepId: 'b' })] });
    expect(reviewerFacts(done)).toBe('Wren · Spark · 2 steps · took 3 min 52 s');
    expect(reviewerFacts(review({ finishedAt: null }))).toBe('Wren · Spark');
  });

  it('describes what was posted', () => {
    const posted = postedViews(
      review({
        posted: [
          {
            kind: 'comment',
            url: 'https://github.com/acme/api/pull/1#r1',
            at: 'x',
            inlineComments: 3,
          },
          { kind: 'approve', url: null, at: 'y', inlineComments: null },
          { kind: 'comment', url: 'javascript:alert(1)', at: 'z', inlineComments: 1 },
        ],
      }),
    );
    expect(posted.map((post) => post.text)).toEqual([
      'A comment with 3 inline notes',
      'An approval',
      'A comment with 1 inline note',
    ]);
    expect(posted.map((post) => post.href)).toEqual([
      'https://github.com/acme/api/pull/1#r1',
      null,
      null,
    ]);
    expect(posted.map((post) => post.approval)).toEqual([false, true, false]);
  });
});

describe('a review’s steps', () => {
  const NOW = Date.parse('2026-11-15T14:02:14Z');

  it('shows how long a finished step took and a running one has run', () => {
    expect(stepView(reviewStep(), NOW)).toMatchObject({ word: 'Done', time: '48 s' });
    expect(
      stepView(
        reviewStep({
          state: 'running',
          outcome: null,
          startedAt: '2026-11-15T14:00:48Z',
          finishedAt: null,
        }),
        NOW,
      ),
    ).toMatchObject({ word: 'Working', time: '1:26' });
    expect(
      stepView(
        reviewStep({ state: 'waiting', outcome: null, startedAt: null, finishedAt: null }),
        NOW,
      ),
    ).toMatchObject({ word: 'Waiting', time: null });
    expect(stepView(reviewStep({ outcome: 'blocked' }), NOW).word).toBe('Blocked');
    expect(stepView(reviewStep({ state: 'failed', outcome: null }), NOW).word).toBe('Failed');
  });

  it('formats times and splits a tool step’s name at its code', () => {
    expect(tookText(232_000)).toBe('3 min 52 s');
    expect(tookText(120_000)).toBe('2 min');
    expect(clockText(134_000)).toBe('2:14');
    expect(activityTime(Date.parse('2026-11-15T14:00:52Z'), '2026-11-15T14:00:00Z')).toBe('0:52');
    expect(activityTime(null, '2026-11-15T14:00:00Z')).toBeNull();
    expect(nameParts('Read `src/app.ts`')).toEqual([
      { text: 'Read ', code: false },
      { text: 'src/app.ts', code: true },
    ]);
  });
});
