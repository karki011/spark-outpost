import { describe, expect, it } from 'vitest';
import { GITHUB_REVIEW_ON_LIMIT, type GithubReviewSettings } from '@spark-outpost/contracts';
import {
  ALREADY_LISTED,
  NOT_A_REPOSITORY,
  applyChange,
  autoLine,
  campRepos,
  canSwitchOn,
  checkoutWord,
  otherRepos,
  repoToAdd,
  toUpdate,
} from './review-settings-model.ts';

const settings: GithubReviewSettings = {
  reviewer: { kind: 'spark', id: 's1' },
  reviewerName: 'Wren',
  autoReview: true,
  repos: [
    { repo: 'northwind/harbor-api', on: true, camp: 'Harbor' },
    { repo: 'northwind/handbook', on: false, camp: 'Handbook' },
    { repo: 'northwind/field-kit', on: false, camp: null },
  ],
};

describe('review settings', () => {
  it('splits camp repositories from the ones added by hand', () => {
    expect(campRepos(settings).map((entry) => entry.repo)).toEqual([
      'northwind/harbor-api',
      'northwind/handbook',
    ]);
    expect(otherRepos(settings).map((entry) => entry.repo)).toEqual(['northwind/field-kit']);
    expect(checkoutWord(settings.repos[0])).toBe('Full checkout');
    expect(checkoutWord(settings.repos[2])).toBe('Diff only');
    expect(checkoutWord(undefined)).toBe('Diff only');
  });

  it('switches one repository and leaves the rest', () => {
    const next = applyChange(settings, { repo: 'Northwind/Handbook', on: true });
    expect(next.repos.map((entry) => entry.on)).toEqual([true, true, false]);
    expect(toUpdate(next).repos).toEqual([
      { repo: 'northwind/harbor-api', on: true },
      { repo: 'northwind/handbook', on: true },
      { repo: 'northwind/field-kit', on: false },
    ]);
  });

  it('refuses an eleventh switched-on repository', () => {
    const full: GithubReviewSettings = {
      ...settings,
      repos: [
        ...Array.from({ length: GITHUB_REVIEW_ON_LIMIT }, (_, index) => ({
          repo: `acme/repo-${index}`,
          on: true,
          camp: null,
        })),
        { repo: 'acme/extra', on: false, camp: null },
      ],
    };
    expect(canSwitchOn(full)).toBe(false);
    expect(applyChange(full, { repo: 'acme/extra', on: true })).toBe(full);
    expect(applyChange(full, { repo: 'acme/repo-0', on: false }).repos[0]!.on).toBe(false);
  });

  it('adds a repository by name or address, off, and removes only hand-added ones', () => {
    expect(repoToAdd(' tessellate/atlas-ui ', settings)).toEqual({ repo: 'tessellate/atlas-ui' });
    expect(repoToAdd('https://github.com/tessellate/atlas-ui.git', settings)).toEqual({
      repo: 'tessellate/atlas-ui',
    });
    expect(repoToAdd('atlas ui', settings)).toEqual({ error: NOT_A_REPOSITORY });
    expect(repoToAdd('Northwind/Field-Kit', settings)).toEqual({ error: ALREADY_LISTED });
    const added = applyChange(settings, { add: 'tessellate/atlas-ui' });
    expect(added.repos.at(-1)).toEqual({ repo: 'tessellate/atlas-ui', on: false, camp: null });
    expect(applyChange(added, { remove: 'tessellate/atlas-ui' }).repos).toEqual(settings.repos);
    expect(applyChange(settings, { remove: 'northwind/harbor-api' }).repos).toEqual(settings.repos);
  });

  it('turns Review automatically off with the reviewer and needs one to turn it on', () => {
    const none = applyChange(settings, { reviewer: null });
    expect(none).toMatchObject({ reviewer: null, reviewerName: null, autoReview: false });
    expect(applyChange(none, { autoReview: true })).toBe(none);
    const picked = applyChange(none, { reviewer: { kind: 'workflow', id: 'w1', name: 'Careful' } });
    expect(applyChange(picked, { autoReview: true }).autoReview).toBe(true);
  });

  it('says who reviews automatically only when something would start', () => {
    expect(autoLine(settings)).toBe('Wren reviews automatically');
    expect(autoLine({ ...settings, autoReview: false })).toBeNull();
    expect(autoLine({ ...settings, reviewer: null, reviewerName: null })).toBeNull();
    expect(
      autoLine({ ...settings, repos: settings.repos.map((entry) => ({ ...entry, on: false })) }),
    ).toBeNull();
    expect(autoLine(undefined)).toBeNull();
  });
});
