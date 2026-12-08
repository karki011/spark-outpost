import { describe, expect, it } from 'vitest';
import { inboxItem as item } from './inbox-item-fixture.ts';
import {
  canMovePin,
  filterRepos,
  movePin,
  OTHERS_SHOWN,
  PIN_LIMIT_LINE,
  repoRows,
  sideBarRepos,
  togglePin,
} from './repo-pins.ts';

const FIVE = ['acme/a', 'acme/b', 'acme/c', 'acme/d', 'acme/e'];

describe('repoRows', () => {
  const items = [
    item({ id: 'a', repo: 'acme/web', group: 'ready_to_merge' }),
    item({ id: 'b', repo: 'acme/api' }),
    item({ id: 'c', repo: 'acme/web' }),
  ];

  it('lists every repository once with its open and ready counts, busiest first', () => {
    expect(repoRows(items, ['acme/docs', 'Acme/Web'], ['acme/tools'])).toEqual([
      { repo: 'acme/web', count: 2, ready: 1, pinned: false },
      { repo: 'acme/api', count: 1, ready: 0, pinned: false },
      { repo: 'acme/docs', count: 0, ready: 0, pinned: false },
      { repo: 'acme/tools', count: 0, ready: 0, pinned: true },
    ]);
  });
});

describe('sideBarRepos', () => {
  const names = Array.from({ length: 10 }, (_, index) => `acme/r${index}`);
  const items = names.flatMap((repo, index) =>
    Array.from({ length: 10 - index }, (_, n) => item({ id: `${repo}#${n}`, repo })),
  );

  it('keeps pins on top in pin order, even with no open pull request', () => {
    const pins = ['acme/empty', 'acme/r9', 'acme/r0'];
    const side = sideBarRepos(repoRows(items, [], pins), pins, false);
    expect(side.pinned.map((row) => row.repo)).toEqual(pins);
    expect(side.pinned[0]).toMatchObject({ count: 0, pinned: true });
  });

  it('shows the six busiest others and folds the rest', () => {
    const pins = ['acme/r0'];
    const side = sideBarRepos(repoRows(items, [], pins), pins, false);
    expect(side.others.map((row) => row.repo)).toEqual(names.slice(1, 1 + OTHERS_SHOWN));
    expect(side.folded).toBe(3);
  });

  it('unfolds on request or when the chosen repository is folded away', () => {
    const rows = repoRows(items, [], []);
    expect(sideBarRepos(rows, [], true)).toMatchObject({ folded: 0 });
    expect(sideBarRepos(rows, [], true).others).toHaveLength(10);
    expect(sideBarRepos(rows, [], false, 'acme/r9').others).toHaveLength(10);
    expect(sideBarRepos(rows, [], false, 'acme/r0').folded).toBe(4);
  });
});

describe('filterRepos', () => {
  const rows = repoRows([], ['acme/search-service', 'acme/user-profiles', 'acme/docs'], []);

  it('matches any part of the name, ignoring case, across every repository', () => {
    expect(filterRepos(rows, ' SE ').map((row) => row.repo)).toEqual([
      'acme/search-service',
      'acme/user-profiles',
    ]);
    expect(filterRepos(rows, 'acme/d').map((row) => row.repo)).toEqual(['acme/docs']);
  });

  it('keeps everything for an empty filter and nothing for no match', () => {
    expect(filterRepos(rows, '  ')).toHaveLength(3);
    expect(filterRepos(rows, 'zzz')).toEqual([]);
  });
});

describe('togglePin', () => {
  it('pins at the end and unpins, ignoring case', () => {
    expect(togglePin(['acme/a'], 'acme/b')).toEqual({ pins: ['acme/a', 'acme/b'] });
    expect(togglePin(['acme/a', 'acme/b'], 'Acme/A')).toEqual({ pins: ['acme/b'] });
  });

  it('refuses a sixth pin and still unpins at the limit', () => {
    expect(togglePin(FIVE, 'acme/f')).toEqual({ refused: PIN_LIMIT_LINE });
    expect(PIN_LIMIT_LINE).toBe('5 repositories are pinned. Unpin one to pin this.');
    expect(togglePin(FIVE, 'acme/c')).toEqual({ pins: ['acme/a', 'acme/b', 'acme/d', 'acme/e'] });
  });
});

describe('movePin', () => {
  it('moves a pin one place up or down', () => {
    expect(movePin(FIVE, 'acme/c', -1)).toEqual(['acme/a', 'acme/c', 'acme/b', 'acme/d', 'acme/e']);
    expect(movePin(FIVE, 'acme/c', 1)).toEqual(['acme/a', 'acme/b', 'acme/d', 'acme/c', 'acme/e']);
  });

  it('leaves the ends and unpinned repositories where they are', () => {
    expect(movePin(FIVE, 'acme/a', -1)).toEqual(FIVE);
    expect(movePin(FIVE, 'acme/e', 1)).toEqual(FIVE);
    expect(movePin(FIVE, 'acme/zzz', 1)).toEqual(FIVE);
    expect(canMovePin(FIVE, 'acme/a', -1)).toBe(false);
    expect(canMovePin(FIVE, 'acme/a', 1)).toBe(true);
    expect(canMovePin(FIVE, 'acme/zzz', 1)).toBe(false);
  });
});
