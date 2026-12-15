import { describe, expect, it } from 'vitest';
import { restConnection } from './connection.ts';
import { ciStatus, pagesCovering, readGateSection, readPull } from './pull-reads.ts';

const run = (name: string, status: string, conclusion: string | null) => ({
  name,
  status,
  conclusion,
});

describe('ciStatus', () => {
  it('is none without check runs', () => {
    expect(ciStatus([])).toEqual({ state: 'none' });
  });

  it('names every failing run once all of them have finished', () => {
    expect(
      ciStatus([
        run('lint', 'completed', 'success'),
        run('test', 'completed', 'failure'),
        run('e2e', 'completed', 'timed_out'),
      ]),
    ).toEqual({ state: 'failing', failing: ['test', 'e2e'] });
  });

  it('is pending while any run has not finished, even when another already failed', () => {
    expect(ciStatus([run('test', 'completed', 'failure'), run('build', 'queued', null)])).toEqual({
      state: 'pending',
    });
    expect(ciStatus([run('lint', 'completed', 'success'), run('test', 'queued', null)])).toEqual({
      state: 'pending',
    });
  });

  it('passes when every run finished without failing, skipped and neutral included', () => {
    expect(
      ciStatus([
        run('lint', 'completed', 'success'),
        run('docs', 'completed', 'skipped'),
        run('info', 'completed', 'neutral'),
      ]),
    ).toEqual({ state: 'passing' });
  });
});

describe('pagesCovering', () => {
  it('reads one GitHub page when the range fits inside it', () => {
    expect(pagesCovering({ offset: 0, limit: 30 })).toEqual([1]);
    expect(pagesCovering({ offset: 100, limit: 100 })).toEqual([2]);
  });

  it('reads two pages when the range crosses a page boundary', () => {
    expect(pagesCovering({ offset: 90, limit: 20 })).toEqual([1, 2]);
    expect(pagesCovering({ offset: 199, limit: 2 })).toEqual([2, 3]);
  });
});

const repo = { owner: 'acme', name: 'web' };
const range = { offset: 0, limit: 30 };
const sha = 'abc123'.repeat(6) + '1234';
const user = { login: 'ana' };
const pull = {
  number: 42,
  title: 'Ship',
  html_url: 'https://github.com/acme/web/pull/42',
  state: 'open',
  user,
  head: { sha, ref: 'feature' },
  base: { ref: 'main' },
  created_at: '2026-10-05T07:00:00Z',
  updated_at: '2026-10-06T12:00:00Z',
};
const passed = run('lint', 'completed', 'success');
const approved = {
  user,
  state: 'APPROVED',
  commit_id: sha,
  submitted_at: pull.updated_at,
  body: 'Looks good.',
};

function github(answer: (route: string, page: number) => unknown, statusCode = 200) {
  return restConnection('token', 'github.com', async (method, path) => {
    expect(method).toBe('GET');
    const url = new URL(path, 'https://api.github.com');
    const route = url.pathname.replace('/repos/acme/web/', '');
    const status = route.endsWith('/status') ? statusCode : 200;
    return {
      status,
      data: answer(route, Number(url.searchParams.get('page') ?? 1)),
      header: () => null,
    };
  });
}

describe('readPull', () => {
  it('reads later pages of reviews, checks and commit statuses at the full head SHA', async () => {
    const connection = github((route, page) => {
      expect(page).toBeLessThanOrEqual(2);
      if (route === 'pulls/42') return pull;
      if (route === 'pulls/42/reviews')
        return page === 1 ? Array(100).fill(approved) : [{ user, state: 'CHANGES_REQUESTED' }];
      if (route === `commits/${sha}/check-runs`)
        return {
          total_count: 101,
          check_runs:
            page === 1 ? Array(100).fill(passed) : [run('backend', 'completed', 'failure')],
        };
      if (route === `commits/${sha}/status`)
        return {
          total_count: 101,
          statuses:
            page === 1
              ? Array(100).fill({ context: 'build', state: 'success' })
              : [{ context: 'deploy', state: 'error' }],
        };
      throw new Error(route);
    });
    const result = await readPull(connection, repo, 42, range);
    expect(result).toMatchObject({
      headSha: sha,
      checksComplete: true,
      statusesComplete: true,
      reviewsComplete: true,
      ci: { state: 'failing', failing: ['backend', 'deploy'] },
      reviewState: 'changes_requested',
    });
    expect(result.reviews[0]).toMatchObject({
      commitSha: sha,
      submittedAt: pull.updated_at,
      body: 'Looks good.',
    });
    expect(result.statuses?.at(-1)).toEqual({ context: 'deploy', state: 'error' });
  });

  it('never advertises passing or approved when the page bound cuts off evidence', async () => {
    const connection = github((route, page) => {
      expect(page).toBeLessThanOrEqual(5);
      if (route === 'pulls/42') return pull;
      if (route.endsWith('/reviews')) return Array(100).fill(approved);
      if (route.endsWith('/status'))
        return {
          total_count: 501,
          statuses: Array(100).fill({ context: 'test', state: 'success' }),
        };
      return { total_count: 501, check_runs: Array(100).fill(passed) };
    });
    expect(await readPull(connection, repo, 42, range)).toMatchObject({
      checksComplete: false,
      reviewsComplete: false,
      statusesComplete: false,
      ci: { state: 'pending' },
      reviewState: 'review',
    });
  });

  it.each([403, 404])(
    'preserves other reads if commit status access returns %i',
    async (status) => {
      const connection = github((route) => {
        if (route === 'pulls/42') return pull;
        if (route.endsWith('/reviews')) return [];
        if (route.endsWith('/status')) return {};
        return { check_runs: [passed] };
      }, status);
      expect(await readPull(connection, repo, 42, range)).toMatchObject({
        checks: [passed],
        checksComplete: true,
        statuses: [],
        statusesComplete: false,
        ci: { state: 'pending' },
      });
    },
  );

  it('keeps timestamps for gate comments and skips unrelated file and review-comment pages', async () => {
    const connection = github((route) => {
      if (route === 'pulls/42')
        return { ...pull, comments: 1, review_comments: 2, changed_files: 3 };
      if (route === 'issues/42/comments')
        return [
          {
            id: 19,
            user,
            body: 'Rechecking',
            created_at: pull.created_at,
            updated_at: pull.updated_at,
          },
        ];
      throw new Error(route);
    });
    expect(await readPull(connection, repo, 42, range, 'issueComments')).toMatchObject({
      issueComments: {
        items: [
          {
            id: 19,
            user: 'ana',
            body: 'Rechecking',
            createdAt: pull.created_at,
            updatedAt: pull.updated_at,
          },
        ],
      },
    });
  });
});

it.each(['reviews', 'checks', 'statuses'] as const)(
  'reads only the requested page beyond 500 for %s',
  async (section) => {
    const connection = github((route, page) => {
      if (route === 'pulls/42') return pull;
      if (section === 'reviews' && route === 'pulls/42/reviews' && page === 7) return [];
      expect(page).toBe(6);
      if (section === 'reviews' && route === 'pulls/42/reviews') return Array(100).fill(approved);
      if (section === 'statuses' && route.endsWith('/status'))
        return {
          total_count: 600,
          statuses: Array(100).fill({ context: 'lint', state: 'success' }),
        };
      if (section === 'checks' && route.endsWith('/check-runs'))
        return { total_count: 600, check_runs: Array(100).fill(passed) };
      throw Error(route);
    });
    const result = await readGateSection(connection, repo, 42, { offset: 590, limit: 20 }, section);
    expect(result.total).toBe(600);
    expect(result.items).toHaveLength(10);
  },
);
