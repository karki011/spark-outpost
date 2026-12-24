import { filterQueue, inboxSections } from './review-queue.ts';
import { describe, expect, it } from 'vitest';
import type { GithubLinkedPull } from '@spark-outpost/contracts';
import { inboxItem as item } from './inbox-item-fixture.ts';
import {
  findRow,
  highlightParts,
  mineGroups,
  queryTerms,
  resultsLine,
  rowCount,
  rowMeta,
  rowWhere,
  searchGroups,
  toReviewGroups,
} from './pull-rows.ts';

const NOW = Date.parse('2026-11-15T14:00:00Z');

const linked: GithubLinkedPull = {
  id: 'tessellate/atlas-ui#77',
  url: 'https://github.com/tessellate/atlas-ui/pull/77',
  repo: 'tessellate/atlas-ui',
  number: 77,
  title: 'Keyboard focus ring on map pins',
  author: 'noor',
  headSha: 'abc',
  requestedAt: '2026-11-15T13:00:00Z',
  projectId: null,
  review: {
    state: 'done',
    headSha: 'abc',
    stale: false,
    posted: null,
    counts: { critical: 0, high: 0, medium: 1, low: 0 },
    notChecked: 0,
    outcome: 'done',
    step: null,
  },
};

const items = [
  item({ id: 'acme/api#1', number: 1, title: 'Rotate refresh tokens', projectId: 'p1' }),
  item({ id: 'acme/api#2', number: 2, title: 'Old signer', group: 'reviewed', author: 'tomas' }),
  item({ id: 'acme/api#3', number: 3, title: 'Rate-limit token refresh', mine: true }),
  item({ id: 'acme/api#4', number: 4, mine: true, group: 'ready_to_merge' }),
  item({
    id: 'acme/api#5',
    number: 5,
    mine: true,
    group: 'waiting',
    ready: {
      state: 'almost',
      blockers: ['checks'],
      since: null,
      checkedHeadSha: null,
      checkedAt: null,
      chatTitle: null,
      stackedOn: null,
      followUpItems: 0,
    },
  }),
];

const labels = (groups: { label: string; rows: { number: number }[] }[]) =>
  groups.map((entry) => [entry.label, entry.rows.map((row) => row.number)]);

describe('the Reviews lists', () => {
  it('puts link reviews first, then what was asked of you, then what you reviewed', () => {
    const groups = toReviewGroups(items, [linked]);
    expect(labels(groups)).toEqual([
      ['Reviewed from a link', [77]],
      ['Review requested', [1]],
      ['Reviewed by you', [2]],
    ]);
    expect(rowCount(groups)).toBe(3);
    expect(findRow(groups, 'acme/api#2')?.title).toBe('Old signer');
    expect(findRow(groups, 'nope')).toBeNull();
  });

  it('lists a link review once when the pull request is also in the inbox', () => {
    const same = { ...linked, id: 'Acme/API#1' };
    expect(labels(toReviewGroups(items, [same]))[0]).toEqual(['Review requested', [1]]);
  });

  it('groups your own by ready to merge, almost ready and not ready yet', () => {
    expect(labels(mineGroups(items))).toEqual([
      ['Ready to merge', [4]],
      ['Almost ready', [5]],
      ['Not ready yet', [3]],
    ]);
  });

  it('names a camp repository short and one from a link in full, marked diff only', () => {
    const [link, asked] = toReviewGroups(items, [linked]);
    expect(rowWhere(asked!.rows[0]!)).toBe('api #1');
    expect(rowWhere(link!.rows[0]!)).toBe('tessellate/atlas-ui #77');
    expect(rowMeta(link!.rows[0]!, NOW)).toEqual(['noor', '1 h', 'Diff only']);
    expect(rowMeta(mineGroups(items)[0]!.rows[0]!, NOW)[0]).toBe('You');
  });
});

describe('searching both tabs', () => {
  const review = toReviewGroups(items, [linked]);
  const mine = mineGroups(items);

  it('matches title, number, author and repository across both tabs', () => {
    expect(labels(searchGroups(review, mine, queryTerms('token')))).toEqual([
      ['To review', [1]],
      ['Your pull requests', [3]],
    ]);
    expect(labels(searchGroups(review, mine, queryTerms('#77')))).toEqual([['To review', [77]]]);
    expect(labels(searchGroups(review, mine, queryTerms('TOMAS')))).toEqual([['To review', [2]]]);
    expect(labels(searchGroups(review, mine, queryTerms('atlas-ui focus')))).toEqual([
      ['To review', [77]],
    ]);
    expect(searchGroups(review, mine, queryTerms('nothing-like-this'))).toEqual([]);
  });

  it('counts results and marks what matched', () => {
    expect(resultsLine(1)).toBe('1 result');
    expect(resultsLine(4)).toBe('4 results');
    expect(highlightParts('Rotate refresh tokens', ['token'])).toEqual([
      { text: 'Rotate refresh ', hit: false },
      { text: 'token', hit: true },
      { text: 's', hit: false },
    ]);
    expect(highlightParts('Plain', [])).toEqual([{ text: 'Plain', hit: false }]);
  });
});

describe('Focus totals', () => {
  it('shows current incomplete reviews without carrying stale findings forward', () => {
    const partial = { ...linked.review, notChecked: 1 };
    for (const [review, count] of [
      [linked.review, 0],
      [partial, 1],
      [{ ...partial, stale: true }, 0],
      [{ ...partial, state: 'running' }, 0],
      [{ ...linked.review, state: 'failed' }, 1],
    ] as const) {
      const incoming = toReviewGroups([], [{ ...linked, review }]);
      expect(rowCount(filterQueue(incoming, 'attention'))).toBe(count);
    }
  });

  it('includes blocked and merge-ready work alongside outstanding requests', () => {
    const own = mineGroups([
      item({ id: 'ready', mine: true, group: 'ready_to_merge' }),
      item({ id: 'blocked', mine: true, group: 'waiting', checks: 'failing' }),
      item({ id: 'pending', mine: true, group: 'waiting' }),
    ]);
    const focus = filterQueue([...toReviewGroups([item()], []), ...own], 'attention');
    expect(rowCount(focus)).toBe(3);
    expect(findRow(focus, 'pending')).toBeNull();
  });
});

it('keeps bots separate and only suggests approval after a complete current review', () => {
  const review = { ...linked.review, counts: { critical: 0, high: 0, medium: 0, low: 0 } };
  const list = [
    item({ review }),
    item({ number: 2, review: { ...review, stale: true } }),
    item({ number: 3, authorIsBot: true }),
    item({ number: 4, review, checks: 'failing' }),
    item({ number: 5, review: { ...review, state: 'running' } }),
  ];
  const sections = inboxSections(toReviewGroups(list, [linked]), []);
  expect(sections.review.map((g) => [g.key, g.rows.map((r) => r.number)])).toEqual([
    ['asked', [2, 4]],
    ['working', [5]],
    ['clear', [1]],
  ]);
  expect(rowCount(sections.bots)).toBe(1);
  expect(rowCount(sections.history)).toBe(4);
});

it('keeps every previously reviewed non-requested pull in history', () => {
  const items = (['approved', 'needs_fixes', 'waiting', 'reviewed'] as const).map((group, index) =>
    item({ id: 'acme/api#' + index, group }),
  );
  const sections = inboxSections(toReviewGroups(items, []), []);
  expect(rowCount(sections.history)).toBe(items.length);
  expect(rowCount(sections.review)).toBe(0);
});
