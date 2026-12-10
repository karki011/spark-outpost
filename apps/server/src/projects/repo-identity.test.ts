import { describe, expect, it } from 'vitest';
import { distinctRepos, matchRepo, type LinkedRepo } from './repo-identity.ts';

function linked(projectId: string, fields: Partial<LinkedRepo> = {}): LinkedRepo {
  return {
    projectId,
    rootPath: `/code/${projectId}`,
    displayPath: `~/code/${projectId}`,
    host: 'github.com',
    slug: 'acme/widgets',
    remoteKey: 'github.com/acme/widgets',
    repoId: null,
    missing: false,
    lastUsedAt: '2026-12-01T00:00:00.000Z',
    ...fields,
  };
}

describe('matching a pull request to a linked project', () => {
  it('matches by the repository id after a rename, and by either name', () => {
    const repos = [
      linked('a', { slug: 'acme/gadgets', remoteKey: 'github.com/acme/widgets', repoId: 7 }),
    ];
    expect(matchRepo(repos, { slug: 'acme/other', repoId: 7 })?.linked.projectId).toBe('a');
    expect(matchRepo(repos, { slug: 'ACME/Gadgets' })?.linked.projectId).toBe('a');
    expect(matchRepo(repos, { slug: 'acme/widgets' })?.linked.projectId).toBe('a');
    expect(matchRepo(repos, { slug: 'acme/other', repoId: 8 })).toBeNull();
  });

  it('never lets a name match override a different known repository id', () => {
    const repos = [
      linked('old', { repoId: 1, lastUsedAt: '2026-12-09T00:00:00.000Z' }),
      linked('new', { repoId: 2, slug: 'acme/renamed' }),
      linked('unknown', { slug: 'acme/renamed', remoteKey: 'github.com/acme/renamed' }),
    ];
    expect(matchRepo(repos, { slug: 'acme/widgets', repoId: 2 })).toMatchObject({
      linked: { projectId: 'new' },
      clones: 1,
    });
    expect(matchRepo(repos, { slug: 'acme/widgets', repoId: 3 })).toBeNull();
  });

  it('keeps hosts apart', () => {
    const repos = [linked('a', { host: 'git.example.com' })];
    expect(matchRepo(repos, { host: 'github.com', slug: 'acme/widgets' })).toBeNull();
    expect(matchRepo(repos, { host: 'git.example.com', slug: 'acme/widgets' })).not.toBeNull();
  });

  it('refuses a match it can’t tell apart by host', () => {
    const repos = [linked('a'), linked('b', { host: 'ghe.example.com' })];
    expect(matchRepo(repos, { slug: 'acme/widgets' })).toBeNull();
    expect(matchRepo(repos, { host: 'ghe.example.com', slug: 'acme/widgets' })).toMatchObject({
      linked: { projectId: 'b' },
      clones: 1,
    });
  });

  it('still matches a project whose folder is missing', () => {
    const found = matchRepo([linked('a', { missing: true })], { slug: 'acme/widgets' });
    expect(found).toMatchObject({ linked: { projectId: 'a', missing: true }, clones: 1 });
  });

  it('picks a present folder over a missing one, then the most recently used', () => {
    const repos = [
      linked('old', { lastUsedAt: '2026-11-01T00:00:00.000Z' }),
      linked('gone', { missing: true, lastUsedAt: '2026-12-09T00:00:00.000Z' }),
      linked('new', { lastUsedAt: '2026-12-05T00:00:00.000Z' }),
    ];
    for (const order of [repos, repos.toReversed()]) {
      expect(matchRepo(order, { slug: 'acme/widgets' })).toMatchObject({
        linked: { projectId: 'new' },
        clones: 3,
      });
    }
  });

  it('breaks a tie by project id so the pick never changes', () => {
    const repos = [linked('b'), linked('a')];
    expect(matchRepo(repos, { slug: 'acme/widgets' })?.linked.projectId).toBe('a');
    expect(matchRepo(repos.toReversed(), { slug: 'acme/widgets' })?.linked.projectId).toBe('a');
  });

  it('lists each repository once, using the preferred clone', () => {
    const repos = [
      linked('gone', { missing: true }),
      linked('here'),
      linked('notes', { slug: 'acme/notes', remoteKey: 'github.com/acme/notes' }),
    ];
    expect(distinctRepos(repos).map((entry) => entry.projectId)).toEqual(['here', 'notes']);
  });
});
