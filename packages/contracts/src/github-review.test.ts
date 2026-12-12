import { describe, expect, it } from 'vitest';
import { parsePullLink, repoOfPull, reviewRepoOn } from './github-review.ts';

describe('review repositories', () => {
  it('finds a switched-on repository ignoring case', () => {
    const repos = [
      { repo: 'Acme/Widgets', on: true },
      { repo: 'acme/docs', on: false },
    ];
    expect(reviewRepoOn(repos, 'acme/widgets')).toBe(true);
    expect(reviewRepoOn(repos, 'acme/docs')).toBe(false);
    expect(reviewRepoOn(repos, 'acme/other')).toBe(false);
  });

  it('takes the repository from a pull id', () => {
    expect(repoOfPull('acme/widgets#12')).toBe('acme/widgets');
  });
});

describe('parsePullLink', () => {
  it('reads a pasted pull request link, with or without a scheme and a tail', () => {
    expect(parsePullLink(' https://github.com/tessellate/atlas-ui/pull/77/files?w=1 ')).toEqual({
      host: 'github.com',
      repo: 'tessellate/atlas-ui',
      number: 77,
      pull: 'tessellate/atlas-ui#77',
    });
    expect(parsePullLink('GitHub.example.com/a/b/pull/3')?.host).toBe('github.example.com');
  });

  it('is null for search text and other links', () => {
    expect(parsePullLink('token')).toBeNull();
    expect(parsePullLink('https://github.com/acme/widgets/issues/4')).toBeNull();
    expect(parsePullLink('https://github.com/acme/widgets/pull/0')).toBeNull();
    expect(parsePullLink('acme/widgets/pull/4')).toBeNull();
  });
});
