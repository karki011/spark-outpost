import { describe, expect, it } from 'vitest';
import type { GithubInboxReady } from '@spark-outpost/contracts';
import { inView } from './github-views.ts';
import { inboxItem as item } from './inbox-item-fixture.ts';
import {
  almostReady,
  readyChecklist,
  readyCounts,
  readyHeadline,
  readySections,
  reviewWord,
  waitsOn,
} from './ready-model.ts';

function ready(fields: Partial<GithubInboxReady> = {}): GithubInboxReady {
  return {
    state: 'ready',
    blockers: [],
    since: '2026-12-07T09:00:00Z',
    checkedHeadSha: 'a1b2c3d4e5',
    checkedAt: '2026-12-07T09:00:00Z',
    chatTitle: 'Coupon lost on address change',
    stackedOn: null,
    followUpItems: 0,
    ...fields,
  };
}

const mine = { mine: true, group: 'ready_to_merge' } as const;

describe('readySections', () => {
  const items = [
    item({ ...mine, id: 'new', repo: 'acme/web', ready: ready({ since: '2026-12-07T08:00:00Z' }) }),
    item({ ...mine, id: 'old', repo: 'acme/api', ready: ready({ since: '2026-12-06T08:00:00Z' }) }),
    item({ ...mine, id: 'mid', repo: 'acme/web', ready: ready({ since: '2026-12-07T07:00:00Z' }) }),
    item({ ...mine, id: 'plain', repo: 'acme/web', ready: null }),
    item({ id: 'other', repo: 'acme/web', group: 'waiting' }),
  ];

  it('groups by repository, oldest ready first, with unjudged pull requests last', () => {
    expect(
      readySections(items).map((section) => [section.repo, section.items.map((it) => it.id)]),
    ).toEqual([
      ['acme/api', ['old']],
      ['acme/web', ['mid', 'new', 'plain']],
    ]);
  });

  it('counts ready pull requests per repository', () => {
    expect([...readyCounts(items)]).toEqual([
      ['acme/web', 3],
      ['acme/api', 1],
    ]);
  });
});

describe('almostReady', () => {
  const stacked = item({
    id: 'stacked',
    mine: true,
    group: 'waiting',
    ready: ready({ state: 'almost', blockers: ['stacked'], stackedOn: 418, since: null }),
  });
  const far = item({
    id: 'far',
    mine: true,
    group: 'needs_fixes',
    ready: ready({ state: 'waiting', blockers: ['checks', 'threads'], since: null }),
  });

  it('lists only pull requests one condition away', () => {
    expect(almostReady([stacked, far, item()]).map((entry) => entry.id)).toEqual(['stacked']);
  });

  it('shows them in the Ready to merge view only', () => {
    expect(inView(stacked, 'ready_to_merge')).toBe(true);
    expect(inView(far, 'ready_to_merge')).toBe(false);
    expect(inView(stacked, 'needs_fixes')).toBe(false);
  });

  it('names what each one waits on', () => {
    expect(waitsOn(stacked, 'stacked')).toMatchObject({
      label: 'Stacked',
      text: 'Merge #418 first; this one builds on it.',
    });
    const following = item({ ready: ready({ blockers: ['follow_up'], followUpItems: 2 }) });
    expect(waitsOn(following, 'follow_up')).toMatchObject({
      label: 'Follow-up running',
      text: 'The chat’s agent is working on 2 follow-up items.',
    });
    expect(waitsOn(item({ checks: 'failing' }), 'checks').label).toBe('Checks failing');
    expect(waitsOn(item({ checks: 'pending' }), 'checks').label).toBe('Checks running');
    expect(waitsOn(item({ baseRef: 'main' }), 'behind').text).toBe('It is behind main.');
    expect(waitsOn(item(), 'head').label).toBe('New commit');
  });
});

describe('readyChecklist', () => {
  it('ticks every line of a ready pull request', () => {
    const lines = readyChecklist(item({ approvedBy: ['dana'], ready: ready() }));
    expect(lines.map((line) => line.ok)).toEqual([true, true, true, true, true, true]);
    expect(lines[2]).toMatchObject({ label: 'No change request', note: 'Approved by dana' });
    expect(lines[4]!.label).toBe('Up to date with main, no conflicts');
  });

  it('marks the line a blocker belongs to and adds one for a new commit', () => {
    const stacked = readyChecklist(
      item({ ready: ready({ state: 'almost', blockers: ['stacked'], stackedOn: 4 }) }),
    );
    expect(stacked.filter((line) => !line.ok)).toEqual([
      expect.objectContaining({ key: 'shape', note: 'Stacked' }),
    ]);
    const moved = readyChecklist(item({ ready: ready({ state: 'almost', blockers: ['head'] }) }));
    expect(moved.at(-1)).toMatchObject({ key: 'head', ok: false, note: 'New commit' });
  });

  it('is empty for a pull request Spark does not judge', () => {
    expect(readyChecklist(item())).toEqual([]);
  });
});

describe('wording', () => {
  it('says who approved, or that no review was needed', () => {
    expect(reviewWord(item({ approvedBy: ['dana', 'imani'] })).word).toBe('Approved by dana +1');
    expect(reviewWord(item()).word).toBe('No review needed');
  });

  it('counts pull requests and repositories for the Home line', () => {
    expect(readyHeadline(4, 2)).toBe('4 pull requests ready to merge in 2 repositories');
    expect(readyHeadline(1, 1)).toBe('1 pull request ready to merge in 1 repository');
  });
});
