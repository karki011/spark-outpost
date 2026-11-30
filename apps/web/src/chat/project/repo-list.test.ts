import { describe, expect, it } from 'vitest';
import { CONVERSATION_PROJECTS_MAX } from '@spark-outpost/contracts';
import {
  applyRepoChange,
  findProjects,
  interleave,
  recentProjects,
  repoSummary,
} from './repo-list.ts';

describe('repo list changes', () => {
  const ids = ['a', 'b', 'c'];

  it('adds to the end once, removes, and clears', () => {
    expect(applyRepoChange(ids, { type: 'add', projectId: 'd' })).toEqual(['a', 'b', 'c', 'd']);
    expect(applyRepoChange(ids, { type: 'add', projectId: 'b' })).toEqual(ids);
    expect(applyRepoChange(ids, { type: 'remove', projectId: 'a' })).toEqual(['b', 'c']);
    expect(applyRepoChange(ids, { type: 'clear' })).toEqual([]);
  });

  it('moves a linked repo to the front to make it primary', () => {
    expect(applyRepoChange(ids, { type: 'primary', projectId: 'c' })).toEqual(['c', 'a', 'b']);
    expect(applyRepoChange(ids, { type: 'primary', projectId: 'z' })).toEqual(ids);
  });

  it('never grows past the limit', () => {
    const full = Array.from({ length: CONVERSATION_PROJECTS_MAX }, (_, index) => `p${index}`);
    expect(applyRepoChange(full, { type: 'add', projectId: 'extra' })).toEqual(full);
  });
});

describe('repo helpers', () => {
  it('summarises the primary repo and counts the rest', () => {
    expect(repoSummary([])).toBe('');
    expect(repoSummary(['spark-outpost'])).toBe('spark-outpost');
    expect(repoSummary(['spark-outpost', 'lib', 'docs'])).toBe('spark-outpost +2');
  });

  it('interleaves ranked lists so every repo shows its best matches first', () => {
    expect(interleave([['a1', 'a2', 'a3'], ['b1'], []])).toEqual(['a1', 'b1', 'a2', 'a3']);
  });
});

describe('recent repos', () => {
  const project = (id: string, createdAt: string, lastUsedAt?: string) => ({
    id,
    createdAt,
    ...(lastUsedAt ? { lastUsedAt } : {}),
  });

  it('puts the most recently used or added folder first, skips linked ones, and caps the list', () => {
    const projects = [
      project('alpha', '2026-09-01T00:00:00.000Z', '2026-09-02T00:00:00.000Z'),
      project('beta', '2026-09-03T00:00:00.000Z'),
      project('gamma', '2026-09-01T00:00:00.000Z', '2026-09-20T00:00:00.000Z'),
      project('zeta', '2026-09-25T00:00:00.000Z'),
    ];
    const ids = (list: { id: string }[]) => list.map((entry) => entry.id);
    expect(ids(recentProjects(projects, new Set(), 5))).toEqual(['zeta', 'gamma', 'beta', 'alpha']);
    expect(ids(recentProjects(projects, new Set(['gamma']), 2))).toEqual(['zeta', 'beta']);
  });
});

describe('finding projects', () => {
  const project = (id: string, displayPath: string, createdAt: string) => ({
    id,
    name: id,
    displayPath,
    createdAt,
  });
  const projects = [
    project('feature-ai-entities', '~/CZ/feature-ai-entities', '2026-09-01T00:00:00.000Z'),
    project('Feature-Web-Apps', '~/CZ/feature-web-apps', '2026-09-03T00:00:00.000Z'),
    project('spark-outpost', '~/spark-outpost', '2026-09-02T00:00:00.000Z'),
    project('notes', '~/CZ/notes', '2026-09-04T00:00:00.000Z'),
  ];
  const ids = (list: { id: string }[]) => list.map((entry) => entry.id);

  it('searches every project by name or path, ignoring case, newest first and without a cap', () => {
    expect(ids(findProjects(projects, new Set(), 'FEATURE'))).toEqual([
      'Feature-Web-Apps',
      'feature-ai-entities',
    ]);
    expect(ids(findProjects(projects, new Set(), ' ~/cz '))).toEqual([
      'notes',
      'Feature-Web-Apps',
      'feature-ai-entities',
    ]);
  });

  it('leaves out linked projects and finds nothing for an unknown name', () => {
    expect(ids(findProjects(projects, new Set(['notes']), 'cz'))).toEqual([
      'Feature-Web-Apps',
      'feature-ai-entities',
    ]);
    expect(findProjects(projects, new Set(), 'missing')).toEqual([]);
  });

  it('returns every match, not just the five recent ones', () => {
    const many = Array.from({ length: 7 }, (_, index) =>
      project(`app-${index}`, `~/CZ/app-${index}`, `2026-09-0${index + 1}T00:00:00.000Z`),
    );
    expect(ids(findProjects(many, new Set(), 'app'))).toEqual([
      'app-6',
      'app-5',
      'app-4',
      'app-3',
      'app-2',
      'app-1',
      'app-0',
    ]);
  });
});
