import { describe, expect, it } from 'vitest';
import type { GithubReviewSettings } from '@spark-outpost/contracts';
import { searchSettings } from '../settings/settings-search.ts';
import {
  AUTO_NEEDS_REVIEWER,
  MISSING_REVIEWER,
  applyChange,
  filterRepoRows,
  levelsBlocked,
  repoLevelRows,
  reviewerKey,
  statusLabel,
  toUpdate,
  withCurrentReviewer,
  type ReviewerOption,
} from './auto-review-model.ts';
import { AUTO_REVIEW_ROWS } from './AutoReviewControls.tsx';

const OFF: GithubReviewSettings = {
  reviewer: null,
  reviewerName: null,
  defaultLevel: 'off',
  repos: [],
};

const SPARK: ReviewerOption = {
  kind: 'spark',
  id: '0b9e1f2a-1111-4c3d-9e8f-123456789abc',
  name: 'PR Reviewer',
};
const FLOW: ReviewerOption = { kind: 'workflow', id: 'deep-review', name: 'Deep review' };

function picked(overrides: Partial<GithubReviewSettings> = {}): GithubReviewSettings {
  return applyChange({ ...OFF, ...overrides }, { reviewer: SPARK });
}

describe('applyChange', () => {
  it('picks a reviewer with its name and keeps the levels', () => {
    const next = applyChange({ ...OFF, defaultLevel: 'review' }, { reviewer: FLOW });
    expect(next).toEqual({
      ...OFF,
      reviewer: { kind: 'workflow', id: 'deep-review' },
      reviewerName: 'Deep review',
      defaultLevel: 'review',
    });
  });

  it('ignores level changes until a reviewer is picked', () => {
    expect(applyChange(OFF, { defaultLevel: 'approve' })).toBe(OFF);
    expect(applyChange(OFF, { repo: 'acme/api', level: 'comment' })).toBe(OFF);
  });

  it('sets one repository and replaces it ignoring case', () => {
    const once = applyChange(picked(), { repo: 'Acme/API', level: 'comment' });
    const twice = applyChange(once, { repo: 'acme/api', level: 'approve' });
    expect(twice.repos).toEqual([{ repo: 'acme/api', level: 'approve' }]);
  });

  it('turns every level off when the reviewer becomes None', () => {
    const on = applyChange(picked({ defaultLevel: 'review' }), {
      repo: 'acme/api',
      level: 'approve',
    });
    expect(applyChange(on, { reviewer: null })).toEqual({
      ...OFF,
      repos: [{ repo: 'acme/api', level: 'off' }],
    });
  });

  it('builds the request body without the name', () => {
    expect(toUpdate(picked({ defaultLevel: 'review' }))).toEqual({
      reviewer: { kind: 'spark', id: SPARK.id },
      defaultLevel: 'review',
      repos: [],
    });
  });
});

describe('repository rows', () => {
  it('lists saved and seen repositories once, with the default for unsaved ones', () => {
    const settings = picked({
      defaultLevel: 'review',
      repos: [{ repo: 'acme/api', level: 'off' }],
    });
    const rows = repoLevelRows(settings, ['Acme/API', 'acme/web'], ['acme/web']);
    expect(rows).toEqual([
      { repo: 'acme/api', level: 'off', own: true, linked: false },
      { repo: 'acme/web', level: 'review', own: false, linked: true },
    ]);
    expect(filterRepoRows(rows, ' WEB ').map((row) => row.repo)).toEqual(['acme/web']);
  });

  it('shows every level as off without a reviewer', () => {
    const rows = repoLevelRows({ ...OFF, repos: [{ repo: 'acme/api', level: 'approve' }] }, [], []);
    expect(rows[0]!.level).toBe('off');
  });
});

describe('status and gate', () => {
  it('asks for a reviewer before any level', () => {
    expect(levelsBlocked(OFF)).toBe(AUTO_NEEDS_REVIEWER);
    expect(levelsBlocked(picked())).toBeNull();
  });

  it('says off, on, or how many repositories', () => {
    expect(statusLabel(undefined, [])).toBe('Auto-review off');
    expect(statusLabel(OFF, [])).toBe('Auto-review off');
    const some = picked({ repos: [{ repo: 'acme/api', level: 'review' }] });
    expect(statusLabel(some, repoLevelRows(some, ['acme/web'], []))).toBe(
      'Auto-review in 1 repository',
    );
    const all = picked({ defaultLevel: 'comment' });
    expect(statusLabel(all, repoLevelRows(all, ['acme/web'], []))).toBe('Auto-review on');
  });
});

describe('withCurrentReviewer', () => {
  const groups = { sparks: [SPARK], workflows: [FLOW] };

  it('leaves the lists alone when the reviewer is listed', () => {
    expect(withCurrentReviewer(groups, picked())).toBe(groups);
  });

  it('keeps a deleted reviewer visible in its group', () => {
    const gone = {
      ...OFF,
      reviewer: { kind: 'workflow' as const, id: 'old-flow' },
      reviewerName: null,
    };
    const shown = withCurrentReviewer(groups, gone);
    expect(shown.workflows.map(reviewerKey)).toEqual(['workflow:deep-review', 'workflow:old-flow']);
    expect(shown.workflows[1]!.name).toBe(MISSING_REVIEWER);
  });
});

describe('Settings search', () => {
  it('finds the repository levels', () => {
    const matches = searchSettings('repositories', [
      { id: 'pulls', label: 'GitHub', groupLabel: 'Work', rows: AUTO_REVIEW_ROWS },
    ]);
    expect(matches.map((match) => match.row)).toContain('Repositories');
  });
});
