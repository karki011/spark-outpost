import { describe, expect, it } from 'vitest';
import type { GithubInbox, GithubInboxItem } from '@spark-outpost/contracts';
import { inboxItem as item } from './inbox-item-fixture.ts';
import {
  authorAvatarSrc,
  type ListSections,
  ageLabel,
  defaultGroup,
  foldCounts,
  groupItems,
  hasUpdates,
  listSections,
  sectionOrder,
  markSeen,
  prState,
  sizeLine,
  tileLine,
} from './github-model.ts';

function ids(sections: ListSections): string[] {
  const repos = sections.repos.map(
    (section) => `${section.repo}:${section.items.map((entry) => entry.id).join(',')}`,
  );
  return sections.bots.length > 0
    ? [...repos, `bots:${sections.bots.map((bot) => bot.id).join(',')}`]
    : repos;
}

const NOW = Date.parse('2026-11-16T12:00:00Z');

function inbox(items: GithubInboxItem[], connected = true): GithubInbox {
  return { connected, login: 'me', windowDays: 14, fetchedAt: null, items, problems: [] };
}

describe('ageLabel', () => {
  it('counts minutes, hours, days and weeks', () => {
    expect(ageLabel('2026-11-16T11:59:30Z', NOW)).toBe('now');
    expect(ageLabel('2026-11-16T11:30:00Z', NOW)).toBe('30 min');
    expect(ageLabel('2026-11-16T07:00:00Z', NOW)).toBe('5 h');
    expect(ageLabel('2026-11-14T12:00:00Z', NOW)).toBe('2 d');
    expect(ageLabel('2026-09-01T12:00:00Z', NOW)).toBe('10 w');
  });
});

describe('prState', () => {
  it('puts draft, then conflict, then checks', () => {
    expect(prState(item({ draft: true, conflict: true }))).toBe('draft');
    expect(prState(item({ conflict: true, checks: 'failing' }))).toBe('conflict');
    expect(prState(item({ checks: 'passing', failingChecks: 1 }))).toBe('failing');
    expect(prState(item({ checks: 'pending' }))).toBe('running');
    expect(prState(item({ checks: null }))).toBeNull();
  });

  it('counts failing and conflicting pull requests in a fold', () => {
    expect(foldCounts([item(), item()])).toEqual({ failing: 0, conflicts: 0 });
    expect(
      foldCounts([
        item({ checks: 'failing' }),
        item({ failingChecks: 2 }),
        item({ conflict: true, checks: 'failing' }),
        item({ draft: true, checks: 'failing' }),
      ]),
    ).toEqual({ failing: 2, conflicts: 1 });
  });
});

describe('groups and section lines', () => {
  const items = [
    item({ id: 'a', group: 'needs_fixes', checks: 'failing' }),
    item({ id: 'b', group: 'needs_fixes', conflict: true, projectId: 'p1' }),
    item({ id: 'c', group: 'waiting', updatedAt: '2026-11-13T12:00:00Z', projectId: 'p1' }),
  ];

  it('picks the first group that has items', () => {
    expect(defaultGroup(groupItems(items))).toBe('needs_fixes');
    expect(defaultGroup(groupItems([]))).toBe('review_requested');
  });

  it('writes one line per group', () => {
    const grouped = groupItems(items);
    expect(tileLine('needs_fixes', grouped.needs_fixes, NOW)).toBe('1 failing · 1 conflict');
    expect(tileLine('waiting', grouped.waiting, NOW)).toBe('Oldest 3 days');
    expect(tileLine('ready_to_merge', [item()], NOW)).toBe('Checks pass, nothing unresolved');
    expect(tileLine('review_requested', [item({ unseen: true }), item()], NOW)).toBe('1 new');
    expect(tileLine('review_requested', [item()], NOW)).toBe('All seen');
    expect(tileLine('ready_to_merge', [], NOW)).toBe('Nothing here');
  });
});

describe('listSections', () => {
  it('sorts review requests oldest first, drafts last, whether seen or not', () => {
    const sections = listSections('review_requested', [
      item({ id: 'draft', draft: true, unseen: true, updatedAt: '2026-11-01T00:00:00Z' }),
      item({ id: 'seen-old', updatedAt: '2026-11-02T00:00:00Z' }),
      item({ id: 'new-late', unseen: true, updatedAt: '2026-11-10T00:00:00Z' }),
      item({ id: 'new-early', unseen: true, updatedAt: '2026-11-05T00:00:00Z' }),
    ]);
    expect(ids(sections)).toEqual(['acme/api:seen-old,new-early,new-late,draft']);
  });

  it('keeps a pull request in place once it has been seen', () => {
    const items = [
      item({ id: 'a', unseen: true, updatedAt: '2026-11-02T00:00:00Z' }),
      item({ id: 'b', unseen: true, updatedAt: '2026-11-05T00:00:00Z' }),
    ];
    const before = ids(listSections('review_requested', items));
    const seen = markSeen(inbox(items), 'a', items[0]!.headSha)!.items;
    expect(ids(listSections('review_requested', seen))).toEqual(before);
  });

  it('nests pull requests under their repository, in the order the first one sorts', () => {
    const sections = listSections('needs_fixes', [
      item({ id: 'api-old', updatedAt: '2026-11-01T00:00:00Z' }),
      item({ id: 'web-new', repo: 'acme/web', updatedAt: '2026-11-10T00:00:00Z' }),
      item({ id: 'api-new', updatedAt: '2026-11-08T00:00:00Z' }),
    ]);
    expect(ids(sections)).toEqual(['acme/web:web-new', 'acme/api:api-new,api-old']);
    expect(sectionOrder(sections).map((entry) => entry.id)).toEqual([
      'web-new',
      'api-new',
      'api-old',
    ]);
  });

  it('folds two or more bot review requests into one group after the repositories', () => {
    const sections = listSections('review_requested', [
      item({ id: 'person' }),
      item({ id: 'bot1', authorIsBot: true, repo: 'acme/web' }),
      item({ id: 'bot2', authorIsBot: true }),
    ]);
    expect(ids(sections)).toEqual(['acme/api:person', 'bots:bot1,bot2']);
  });

  it('keeps a single bot and bots outside review requests under their repository', () => {
    expect(ids(listSections('review_requested', [item({ id: 'bot', authorIsBot: true })]))).toEqual(
      ['acme/api:bot'],
    );
    const waiting = listSections('waiting', [
      item({ id: 'b1', authorIsBot: true }),
      item({ id: 'b2', authorIsBot: true }),
    ]);
    expect(waiting.bots).toEqual([]);
  });
});

describe('seen', () => {
  it('clears the marks only for the head that was seen', () => {
    const before = inbox([item({ id: 'a', unseen: true, updatedSinceSeen: true })]);
    expect(markSeen(before, 'a', 'abc')!.items[0]).toMatchObject({
      unseen: false,
      updatedSinceSeen: false,
    });
    expect(markSeen(before, 'a', 'other')!.items[0]!.unseen).toBe(true);
    expect(markSeen(undefined, 'a', 'abc')).toBeUndefined();
  });

  it('shows the rail dot only when connected with something fresh', () => {
    expect(hasUpdates(inbox([item({ updatedSinceSeen: true })]))).toBe(true);
    expect(hasUpdates(inbox([item()]))).toBe(false);
    expect(hasUpdates(inbox([item({ unseen: true })], false))).toBe(false);
    expect(hasUpdates(undefined)).toBe(false);
  });
});

describe('sizeLine', () => {
  it('says lines and files, or nothing when unknown', () => {
    expect(sizeLine(item())).toBe('+10 −2 in 3 files');
    expect(sizeLine(item({ changedFiles: 1 }))).toBe('+10 −2 in 1 file');
    expect(sizeLine(item({ additions: null }))).toBeNull();
  });
});

describe('authorAvatarSrc', () => {
  it("asks Spark's server for the author's picture on the pull request's host", () => {
    const src = authorAvatarSrc({ url: 'https://ghe.acme.dev/acme/api/pull/3', author: 'mira-k' });
    expect(src).toBe('/api/github/inbox/avatar?host=ghe.acme.dev&login=mira-k');
    expect(authorAvatarSrc({ url: 'not a url', author: 'mira-k' })).toBeUndefined();
  });
});
