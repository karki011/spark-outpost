import { describe, expect, it } from 'vitest';
import {
  NO_REPLY,
  OUTCOME_UNKNOWN,
  POST_REFUSALS,
  REVIEW_DEBOUNCE_MS,
  autoReviewAnywhere,
  autoReviewWanted,
  debouncedDue,
  earlierStepRefusal,
  editsOutsideReview,
  postEvent,
  postRefusal,
  updateTarget,
  reviewEnd,
  reviewSummary,
  type PostGrant,
} from './decide.ts';
import { NO_REVIEW_SETTINGS, type StoredReviewSettings } from './settings.ts';

const on: StoredReviewSettings = {
  ...NO_REVIEW_SETTINGS,
  reviewer: { kind: 'spark', id: 'a1' },
  autoReview: true,
  repos: [{ repo: 'Acme/Widgets', on: true }],
};

const item = {
  id: 'acme/widgets#4',
  repo: 'acme/widgets',
  group: 'review_requested' as const,
  draft: false,
  authorIsBot: false,
  headSha: 'h2',
};

describe('who gets reviewed automatically', () => {
  it('reviews a requested, ready, human pull request at a head not reviewed yet', () => {
    expect(autoReviewWanted(item, on, new Set(['h1']))).toBe(true);
  });

  it('leaves it alone when its repository or the switch is off, or no reviewer is picked', () => {
    expect(autoReviewWanted(item, { ...on, autoReview: false }, new Set())).toBe(false);
    expect(autoReviewWanted(item, { ...on, reviewer: null }, new Set())).toBe(false);
    const repoOff = { ...on, repos: [{ repo: 'Acme/Widgets', on: false }] };
    expect(autoReviewWanted(item, repoOff, new Set())).toBe(false);
    const otherOn = { ...on, repos: [{ repo: 'acme/docs', on: true }] };
    expect(autoReviewWanted(item, otherOn, new Set())).toBe(false);
  });

  it('sees auto-review as on only with the switch, a reviewer and a switched-on repository', () => {
    expect(autoReviewAnywhere(on)).toBe(true);
    expect(autoReviewAnywhere({ ...on, autoReview: false })).toBe(false);
    expect(autoReviewAnywhere({ ...on, repos: [{ repo: 'a/b', on: false }] })).toBe(false);
    expect(autoReviewAnywhere({ ...on, reviewer: null })).toBe(false);
  });

  it('skips drafts, bots, the user’s own pull requests and heads already reviewed', () => {
    expect(autoReviewWanted({ ...item, draft: true }, on, new Set())).toBe(false);
    expect(autoReviewWanted({ ...item, authorIsBot: true }, on, new Set())).toBe(false);
    expect(autoReviewWanted({ ...item, group: 'needs_fixes' }, on, new Set())).toBe(false);
    expect(autoReviewWanted(item, on, new Set(['h2']))).toBe(false);
  });

  it('waits the debounce before a queued review is due', () => {
    const now = new Date('2026-11-17T10:00:00Z');
    expect(debouncedDue(now).getTime() - now.getTime()).toBe(REVIEW_DEBOUNCE_MS);
  });
});

describe('the review summary on an inbox row', () => {
  it('is stale when the review was for an older head and names an approval first', () => {
    expect(
      reviewSummary({ state: 'done', headSha: 'h1', posted: ['comment', 'approve'] }, 'h2'),
    ).toMatchObject({ state: 'done', headSha: 'h1', stale: true, posted: 'approve' });
    expect(reviewSummary({ state: 'running', headSha: 'h2', posted: [] }, 'h2')).toEqual({
      state: 'running',
      headSha: 'h2',
      stale: false,
      posted: null,
      counts: null,
      notChecked: 0,
      outcome: null,
      step: null,
    });
    expect(reviewSummary(undefined, 'h2')).toBeNull();
  });

  it('counts marked findings, what was not checked and the worst outcome of a finished review', () => {
    const steps = [
      { state: 'succeeded' as const, outcome: 'done' as const, notChecked: 0 },
      { state: 'succeeded' as const, outcome: 'partial' as const, notChecked: 2 },
    ];
    const body = '[High] a/b.ts:3 broken\n[Low] nit\nResult: partial';
    expect(
      reviewSummary({ state: 'done', headSha: 'h2', posted: [], body, steps }, 'h2'),
    ).toMatchObject({
      counts: { critical: 0, high: 1, medium: 0, low: 1 },
      notChecked: 2,
      outcome: 'partial',
      step: null,
    });
    expect(
      reviewSummary({ state: 'done', headSha: 'h2', posted: [], body: 'Looks fine.' }, 'h2')
        ?.counts,
    ).toBeNull();
  });

  it('says which step a running review is on', () => {
    const steps = [
      { state: 'succeeded' as const, outcome: 'done' as const, notChecked: 0 },
      { state: 'running' as const, outcome: null, notChecked: 0 },
      { state: 'waiting' as const, outcome: null, notChecked: 0 },
    ];
    expect(
      reviewSummary({ state: 'running', headSha: 'h2', posted: [], steps }, 'h2')?.step,
    ).toEqual({ at: 2, of: 3 });
  });
});

const grant: PostGrant = {
  pull: 'acme/widgets#4',
  state: 'running',
  stopping: false,
  mayPost: true,
};

describe('what the reviewer may post', () => {
  it('allows a comment and a thread reply on the reviewed pull request', () => {
    expect(postRefusal({ action: 'comment' }, grant)).toBeNull();
    expect(postRefusal({ action: 'comment', pull: 'ACME/widgets#4' }, grant)).toBeNull();
    expect(postRefusal({ action: 'reply', replyTo: 12 }, grant)).toBeNull();
  });

  it('refuses another pull request', () => {
    expect(postRefusal({ action: 'comment', pull: 'acme/widgets#5' }, grant)).toContain(
      POST_REFUSALS.otherPull,
    );
  });

  it('allows an approval wherever posting is allowed', () => {
    expect(postRefusal({ action: 'approve' }, grant)).toBeNull();
    expect(postRefusal({ action: 'approve' }, { ...grant, mayPost: false })).toBe(
      POST_REFUSALS.noPost,
    );
  });

  it('never requests changes, merges or dismisses', () => {
    const all = grant;
    for (const action of ['request_changes', 'REQUEST_CHANGES', 'merge', 'dismiss', 'resolve']) {
      expect(postRefusal({ action }, all)).toBe(POST_REFUSALS.action);
    }
  });

  it('refuses everything with posting off, outside a review run or once it ends', () => {
    expect(postRefusal({ action: 'comment' }, { ...grant, mayPost: false })).toBe(
      POST_REFUSALS.noPost,
    );
    expect(postRefusal({ action: 'comment' }, null)).toBe(POST_REFUSALS.notReview);
    expect(postRefusal({ action: 'comment' }, { ...grant, state: 'done' })).toBe(
      POST_REFUSALS.finished,
    );
    expect(postRefusal({ action: 'comment' }, { ...grant, stopping: true })).toBe(
      POST_REFUSALS.finished,
    );
  });

  it('needs the thread for a reply', () => {
    expect(postRefusal({ action: 'reply' }, grant)).toBe(POST_REFUSALS.replyTo);
  });
});

describe('inline comments and updates', () => {
  const inline = { path: 'a.ts', line: 2, body: 'x' };

  it('takes new inline comments on a comment or approve, and edits by id on an update', () => {
    const all = grant;
    expect(postRefusal({ action: 'comment', comments: [inline] }, grant)).toBeNull();
    expect(postRefusal({ action: 'approve', comments: [{ ...inline, side: 'LEFT' }] }, all)).toBe(
      null,
    );
    expect(postRefusal({ action: 'update', comments: [{ id: 5, body: 'y' }] }, grant)).toBeNull();
    expect(postRefusal({ action: 'update' }, grant)).toBeNull();
  });

  it('refuses comments of the wrong shape or too many', () => {
    expect(postRefusal({ action: 'comment', comments: [{ path: 'a.ts', body: 'x' }] }, grant)).toBe(
      POST_REFUSALS.newComment,
    );
    expect(postRefusal({ action: 'comment', comments: [{ ...inline, side: 'UP' }] }, grant)).toBe(
      POST_REFUSALS.newComment,
    );
    expect(postRefusal({ action: 'update', comments: [inline] }, grant)).toBe(
      POST_REFUSALS.editComment,
    );
    expect(postRefusal({ action: 'reply', replyTo: 1, comments: [inline] }, grant)).toBe(
      POST_REFUSALS.replyComments,
    );
    const many = Array.from({ length: 31 }, () => inline);
    expect(postRefusal({ action: 'comment', comments: many }, grant)).toBe(
      POST_REFUSALS.tooManyComments,
    );
  });

  it('names the GitHub event of each action', () => {
    expect(['comment', 'approve', 'reply', 'update', 'merge'].map(postEvent)).toEqual([
      'COMMENT',
      'APPROVE',
      'REPLY',
      'UPDATE',
      null,
    ]);
  });

  it('updates the latest review Spark posted, never a reply or a review it did not post', () => {
    const recorded = [
      { githubId: '7001', url: 'https://github.com/a/b/pull/1#discussion_r7001' },
      { githubId: '9002', url: 'https://github.com/a/b/pull/1#pullrequestreview-9002' },
      { githubId: '9001', url: null },
    ];
    expect(updateTarget(recorded, undefined)).toEqual({ reviewId: 9002 });
    expect(updateTarget(recorded, 9001)).toEqual({ reviewId: 9001 });
    expect(updateTarget(recorded, 7001)).toEqual({ refusal: POST_REFUSALS.notOurs });
    expect(updateTarget(recorded, 555)).toEqual({ refusal: POST_REFUSALS.notOurs });
    expect(updateTarget([], undefined)).toEqual({ refusal: POST_REFUSALS.noEarlierReview });
  });

  it('edits only inline comments of that review', () => {
    expect(editsOutsideReview([{ id: 1, body: 'x' }], new Set([1, 2]))).toBe(false);
    expect(editsOutsideReview([{ id: 3, body: 'x' }], new Set([1, 2]))).toBe(true);
  });
});

describe('approving after earlier steps', () => {
  it('allows it when every earlier step is done with no refusals', () => {
    expect(
      earlierStepRefusal([{ stepId: 'tests', state: 'succeeded', outcome: 'done', refused: [] }]),
    ).toBeNull();
    expect(
      earlierStepRefusal([{ stepId: 'old', state: 'succeeded', outcome: null, refused: [] }]),
    ).toBeNull();
  });

  it('names a partial or blocked step', () => {
    expect(
      earlierStepRefusal([
        { stepId: 'tests', state: 'succeeded', outcome: 'partial', refused: [] },
      ]),
    ).toBe('Not approved: tests is partial (its report says partial). Post a comment instead.');
    expect(
      earlierStepRefusal([
        { stepId: 'lint', state: 'succeeded', outcome: 'done', refused: [] },
        {
          stepId: 'build',
          state: 'succeeded',
          outcome: 'blocked',
          refused: [{ what: 'pnpm i', reason: 'offline' }],
        },
      ]),
    ).toBe('Not approved: build is blocked (refused: pnpm i: offline). Post a comment instead.');
  });

  it('names an earlier step that failed, which has no outcome', () => {
    expect(
      earlierStepRefusal([{ stepId: 'build', state: 'failed', outcome: null, refused: [] }]),
    ).toBe('Not approved: build failed (it has no result). Post a comment instead.');
  });

  it('names a step that recorded refusals even when it says done', () => {
    expect(
      earlierStepRefusal([
        { stepId: 'lint', state: 'succeeded', outcome: 'done', refused: [{ what: 'git push' }] },
      ]),
    ).toBe('Not approved: lint recorded refusals (refused: git push). Post a comment instead.');
  });
});

describe('what a finished run leaves as the review', () => {
  const chain = [
    { id: 'look', dependsOn: [] },
    { id: 'write', dependsOn: ['look'] },
  ];

  it('keeps the last step’s reply verbatim', () => {
    const steps = [
      { stepId: 'look', state: 'succeeded' as const, note: 'notes' },
      { stepId: 'write', state: 'succeeded' as const, note: '<details>ok</details>' },
    ];
    expect(reviewEnd('succeeded', chain, steps, false)).toEqual({
      state: 'done',
      body: '<details>ok</details>',
      error: null,
    });
  });

  it('joins the replies of parallel last steps', () => {
    const parallel = [
      { id: 'a', dependsOn: [] },
      { id: 'b', dependsOn: [] },
    ];
    const steps = [
      { stepId: 'a', state: 'succeeded' as const, note: 'A' },
      { stepId: 'b', state: 'succeeded' as const, note: 'B' },
    ];
    expect(reviewEnd('succeeded', parallel, steps, false).body).toBe('A\n\n---\n\nB');
  });

  it('fails without a reply, on a failed step and when the outcome is unknown', () => {
    const silent = [{ stepId: 'write', state: 'succeeded' as const, note: ' ' }];
    expect(reviewEnd('succeeded', chain, silent, false)).toMatchObject({ error: NO_REPLY });
    const failed = [{ stepId: 'look', state: 'failed' as const, note: 'boom' }];
    expect(reviewEnd('failed', chain, failed, false)).toMatchObject({
      state: 'failed',
      error: 'boom',
    });
    expect(reviewEnd('outcome_unknown', chain, [], false)).toMatchObject({
      error: OUTCOME_UNKNOWN,
    });
  });

  it('is stopped when the user stopped it', () => {
    expect(reviewEnd('cancelled', chain, [], false).state).toBe('stopped');
    expect(reviewEnd('outcome_unknown', chain, [], true).state).toBe('stopped');
  });
});
