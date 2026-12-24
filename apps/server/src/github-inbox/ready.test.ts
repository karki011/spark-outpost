import { describe, expect, it } from 'vitest';
import type { TrackedPull } from '../persistence/tracked-pulls.ts';
import { NO_DETAILS } from '../pr-tracking/details.ts';
import {
  groupWhenJudged,
  judgedBySpark,
  openBranches,
  readiness,
  stackedOn,
  type GithubFacts,
  type OwnedPull,
} from './ready.ts';

const HEAD = 'a'.repeat(40);
const NEW_HEAD = 'b'.repeat(40);
const SINCE = new Date('2026-12-07T09:00:00Z');

function owned(fields: Partial<TrackedPull> = {}, openItems = 0): OwnedPull {
  const pull = {
    prState: 'open',
    followUp: true,
    draft: false,
    headSha: HEAD,
    checks: 'passing',
    review: 'none',
    phase: 'watching',
    details: NO_DETAILS,
    cleanHeadSha: HEAD,
    cleanSince: SINCE,
    lastPolledAt: SINCE,
    ...fields,
  } as TrackedPull;
  return { pull, chatTitle: 'Coupon lost on address change', openItems };
}

function github(fields: Partial<GithubFacts> = {}): GithubFacts {
  return { headSha: HEAD, conflict: false, behind: false, stackedOn: null, ...fields };
}

const reviewThread = {
  key: 'review_comment:2',
  author: 'alice',
  path: null,
  line: null,
  excerpt: 'Please rename',
  url: null,
  at: null,
};

describe('readiness', () => {
  it('is ready when the clean rule holds for the head GitHub shows', () => {
    expect(readiness(owned(), github())).toEqual({
      state: 'ready',
      blockers: [],
      since: SINCE.toISOString(),
      checkedHeadSha: HEAD,
      checkedAt: SINCE.toISOString(),
      chatTitle: 'Coupon lost on address change',
      stackedOn: null,
      followUpItems: 0,
    });
  });

  it('is not ready while stacked on another open pull request', () => {
    const ready = readiness(owned(), github({ stackedOn: 418 }));
    expect(ready).toMatchObject({ state: 'almost', blockers: ['stacked'], stackedOn: 418 });
    expect(ready.since).toBeNull();
  });

  it.each([
    ['draft', owned({ draft: true }), github()],
    ['checks', owned({ checks: 'pending' }), github()],
    ['changes_requested', owned({ review: 'changes_requested' }), github()],
    [
      'threads',
      owned({ details: { ...NO_DETAILS, threads: [reviewThread], threadCount: 1 } }),
      github(),
    ],
    ['follow_up', owned({ phase: 'fixing' }), github()],
    ['follow_up', owned({}, 2), github()],
    ['conflict', owned(), github({ conflict: true, behind: true })],
    ['behind', owned(), github({ behind: true })],
  ] as const)('is almost ready when only %s is in the way', (blocker, chatPull, facts) => {
    expect(readiness(chatPull, facts)).toMatchObject({ state: 'almost', blockers: [blocker] });
  });

  it('leaves the list when a new head arrives', () => {
    const ready = readiness(owned(), github({ headSha: NEW_HEAD }));
    expect(ready).toMatchObject({ state: 'almost', blockers: ['head'], since: null });
  });

  it('waits for the poller before calling an unchecked head ready', () => {
    const unchecked = owned({ cleanHeadSha: null, cleanSince: null });
    expect(readiness(unchecked, github())).toMatchObject({ state: 'almost', blockers: ['head'] });
  });

  it('is neither ready nor almost ready with two things in the way', () => {
    const ready = readiness(owned({ checks: 'failing' }, 1), github({ stackedOn: 7 }));
    expect(ready).toMatchObject({ state: 'waiting', blockers: ['checks', 'follow_up', 'stacked'] });
  });
});

describe('judgedBySpark', () => {
  it('covers only the user’s own open pull requests with follow-up on', () => {
    expect(judgedBySpark(owned(), true)).toBe(true);
    expect(judgedBySpark(owned(), false)).toBe(false);
    expect(judgedBySpark(undefined, true)).toBe(false);
    expect(judgedBySpark(owned({ followUp: false }), true)).toBe(false);
    expect(judgedBySpark(owned({ prState: 'merged' }), true)).toBe(false);
  });
});

describe('groupWhenJudged', () => {
  it('moves a ready pull request in and one GitHub alone called ready out', () => {
    const ready = readiness(owned(), github());
    const almost = readiness(owned(), github({ stackedOn: 3 }));
    expect(groupWhenJudged(ready, 'waiting')).toBe('ready_to_merge');
    expect(groupWhenJudged(almost, 'ready_to_merge')).toBe('waiting');
    expect(groupWhenJudged(almost, 'needs_fixes')).toBe('needs_fixes');
  });
});

describe('stackedOn', () => {
  const branches = openBranches([
    { host: 'github.com', repo: 'Acme/Storefront', number: 418, headRef: 'spark/tax-line' },
    { host: 'github.com', repo: 'acme/storefront', number: 419, headRef: 'spark/tax-mobile' },
  ]);
  const pull = { host: 'github.com', repo: 'acme/storefront', number: 419 };

  it('names the open pull request whose branch is the base', () => {
    expect(stackedOn({ ...pull, baseRef: 'spark/tax-line' }, branches)).toBe(418);
  });

  it('is null for a base that is no open pull request, another repository or itself', () => {
    expect(stackedOn({ ...pull, baseRef: 'main' }, branches)).toBeNull();
    expect(
      stackedOn({ ...pull, repo: 'acme/docs', baseRef: 'spark/tax-line' }, branches),
    ).toBeNull();
    expect(stackedOn({ ...pull, baseRef: 'spark/tax-mobile' }, branches)).toBeNull();
  });
});

it('blocks a low or absent bot score and ignores the previous head', () => {
  const pull = (actual: number | null) =>
    owned({
      details: {
        ...NO_DETAILS,
        goal: { head: HEAD, cap: null, score: { bot: 'review[bot]', minimum: 5, actual } },
      },
    });
  for (const score of [4, null]) {
    expect(readiness(pull(score), github())).toMatchObject({
      state: 'almost',
      blockers: ['score'],
      score: { actual: score },
    });
  }
  expect(readiness(pull(5), github())).toMatchObject({ state: 'ready', blockers: [] });
  expect(readiness(pull(5), github({ headSha: NEW_HEAD }))).toMatchObject({
    state: 'waiting',
    score: { actual: null },
  });
});
