import { describe, expect, it } from 'vitest';
import type { GithubInbox, GithubInboxItem } from '@spark-outpost/contracts';
import { inboxItem as item } from './inbox-item-fixture.ts';
import { ageLabel, hasUpdates, markSeen, sizeLine } from './github-model.ts';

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
