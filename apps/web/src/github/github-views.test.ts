import { describe, expect, it } from 'vitest';
import { groupItems } from './github-model.ts';
import { inboxItem as item } from './inbox-item-fixture.ts';
import {
  allSections,
  filterByRepo,
  foldsOf,
  inView,
  repoCounts,
  repoName,
  viewCounts,
} from './github-views.ts';

describe('repositories', () => {
  const items = [
    item({ id: 'a', repo: 'acme/web' }),
    item({ id: 'b', repo: 'acme/api' }),
    item({ id: 'c', repo: 'acme/web' }),
    item({ id: 'd', repo: 'beta/api' }),
  ];

  it('counts pull requests per repository, most first, then by name', () => {
    expect(repoCounts(items)).toEqual([
      { repo: 'acme/web', count: 2 },
      { repo: 'acme/api', count: 1 },
      { repo: 'beta/api', count: 1 },
    ]);
    expect(repoCounts([])).toEqual([]);
  });

  it('names a repository without its owner unless another owner has the same name', () => {
    const repos = repoCounts(items);
    expect(repoName('acme/web', repos)).toBe('web');
    expect(repoName('acme/api', repos)).toBe('acme/api');
    expect(repoName('beta/api', repos)).toBe('beta/api');
  });

  it('filters to one repository, or keeps every pull request', () => {
    expect(filterByRepo(items, 'acme/web').map((entry) => entry.id)).toEqual(['a', 'c']);
    expect(filterByRepo(items, null)).toHaveLength(4);
  });
});

describe('views', () => {
  it('counts every view, with the total for All', () => {
    expect(
      viewCounts([
        item(),
        item({ group: 'needs_fixes' }),
        item({ group: 'needs_fixes' }),
        item({ group: 'approved' }),
      ]),
    ).toEqual({
      all: 4,
      review_requested: 1,
      needs_fixes: 2,
      ready_to_merge: 0,
      waiting: 0,
      reviewed: 0,
      approved: 1,
    });
  });

  it('shows every pull request in All and only its own group elsewhere', () => {
    const fixes = item({ group: 'needs_fixes' });
    expect(inView(fixes, 'all')).toBe(true);
    expect(inView(fixes, 'needs_fixes')).toBe(true);
    expect(inView(fixes, 'review_requested')).toBe(false);
  });
});

describe('allSections', () => {
  it('lists non-empty groups in order, sorted, with bot review requests apart', () => {
    const sections = allSections(
      groupItems([
        item({ id: 'waits', group: 'waiting' }),
        item({ id: 'bot1', authorIsBot: true }),
        item({ id: 'person', unseen: true }),
        item({ id: 'bot2', authorIsBot: true }),
        item({ id: 'old', group: 'approved' }),
      ]),
    );
    expect(
      sections.map((section) => ({
        group: section.group,
        count: section.count,
        items: section.items.map((entry) => entry.id),
        bots: section.bots.map((entry) => entry.id),
      })),
    ).toEqual([
      { group: 'review_requested', count: 3, items: ['person'], bots: ['bot1', 'bot2'] },
      { group: 'waiting', count: 1, items: ['waits'], bots: [] },
      { group: 'approved', count: 1, items: ['old'], bots: [] },
    ]);
  });

  it('names the folds that hide an opened pull request', () => {
    const bot1 = item({ id: 'bot1', authorIsBot: true });
    const bot2 = item({ id: 'bot2', authorIsBot: true });
    const old = item({ id: 'old', group: 'approved' });
    const sections = allSections(groupItems([bot1, bot2, old]));
    expect(foldsOf(sections[0]!.bots[0], sections)).toEqual([
      'review_requested',
      'review_requested:bots',
    ]);
    expect(foldsOf(old, sections)).toEqual(['approved']);
    expect(foldsOf(undefined, sections)).toEqual([]);
  });
});
