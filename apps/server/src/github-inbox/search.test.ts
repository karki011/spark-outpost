import { describe, expect, it } from 'vitest';
import { GitHubBackoff } from '../ship/github/rate-limit.ts';
import { restConnection } from '../ship/github/connection.ts';
import { search, inboxQuery, parseInboxPage, repoChunks, globalQuery } from './search.ts';

const HEAD = 'c'.repeat(40);

function node(fields: Record<string, unknown> = {}) {
  return {
    number: 12,
    title: 'Add a gadget',
    url: 'https://github.com/acme/widgets/pull/12',
    isDraft: false,
    updatedAt: '2026-11-15T10:00:00Z',
    createdAt: '2026-11-12T08:00:00Z',
    headRefName: 'WEB-7-gadget',
    baseRefName: 'main',
    bodyText: 'Adds the gadget.',
    labels: { nodes: [{ name: 'feature', color: 'a2eeef' }, { name: 'odd', color: 'nope' }, null] },
    assignees: {
      nodes: [{ login: 'carol', avatarUrl: 'https://avatars.githubusercontent.com/u/3?v=4' }, null],
    },
    comments: { totalCount: 5 },
    headRefOid: HEAD,
    additions: 10,
    deletions: 2,
    changedFiles: 3,
    reviewDecision: 'REVIEW_REQUIRED',
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'BLOCKED',
    repository: { nameWithOwner: 'acme/widgets' },
    author: {
      __typename: 'User',
      login: 'alice',
      avatarUrl: 'https://avatars.githubusercontent.com/u/9?v=4',
    },
    reviewRequests: {
      nodes: [{ requestedReviewer: { login: 'hazel' } }, { requestedReviewer: {} }],
    },
    latestReviews: {
      nodes: [
        {
          state: 'COMMENTED',
          author: { login: 'bob', avatarUrl: 'https://avatars.githubusercontent.com/u/2?v=4' },
        },
      ],
    },
    viewerLatestReview: { state: 'COMMENTED' },
    reviewThreads: { nodes: [{ isResolved: true }, { isResolved: false }] },
    commits: {
      nodes: [
        {
          commit: {
            statusCheckRollup: {
              state: 'FAILURE',
              contexts: {
                nodes: [
                  { status: 'COMPLETED', conclusion: 'FAILURE' },
                  { status: 'COMPLETED', conclusion: 'SUCCESS' },
                  {},
                ],
              },
            },
          },
        },
      ],
    },
    ...fields,
  };
}

const page = (review: unknown[], mine: unknown[], extra: Record<string, unknown> = {}) => ({
  data: {
    viewer: { login: 'hazel' },
    review: { issueCount: review.length, nodes: review },
    mine: { issueCount: mine.length, nodes: mine },
    ...extra,
  },
});

describe('parsing the inbox search', () => {
  it('reads the facts of a pull request', () => {
    const parsed = parseInboxPage(page([node()], []), 'review');
    expect(parsed.viewer).toBe('hazel');
    expect(parsed.error).toBeNull();
    expect(parsed.pulls).toEqual([
      expect.objectContaining({
        repo: 'acme/widgets',
        number: 12,
        author: 'alice',
        authorIsBot: false,
        avatars: [
          { login: 'alice', url: 'https://avatars.githubusercontent.com/u/9?v=4' },
          { login: 'carol', url: 'https://avatars.githubusercontent.com/u/3?v=4' },
          { login: 'bob', url: 'https://avatars.githubusercontent.com/u/2?v=4' },
        ],
        headRef: 'WEB-7-gadget',
        baseRef: 'main',
        createdAt: '2026-11-12T08:00:00Z',
        bodyPreview: 'Adds the gadget.',
        labels: [
          { name: 'feature', color: 'a2eeef' },
          { name: 'odd', color: null },
        ],
        assignees: ['carol'],
        comments: 5,
        headSha: HEAD,
        requestedReviewers: ['hazel'],
        reviews: [{ login: 'bob', state: 'COMMENTED' }],
        viewerReview: 'COMMENTED',
        unresolvedThreads: 1,
        checks: 'failing',
        failingChecks: 1,
        reviewRequested: true,
      }),
    ]);
  });

  it('cuts a long description preview and falls back when the new fields are missing', () => {
    const parsed = parseInboxPage(
      page(
        [
          node({
            bodyText: 'x'.repeat(5_000),
            createdAt: undefined,
            baseRefName: null,
            labels: null,
            assignees: 'x',
            comments: null,
          }),
        ],
        [],
      ),
      'review',
    );
    expect(parsed.pulls[0]).toMatchObject({
      createdAt: '2026-11-15T10:00:00Z',
      baseRef: '',
      labels: [],
      assignees: [],
      comments: null,
    });
    expect(parsed.pulls[0]?.bodyPreview).toHaveLength(2_000);
  });

  it('marks pull requests found by the reviewed search', () => {
    const parsed = parseInboxPage(
      { data: { viewer: { login: 'hazel' }, reviewed: { issueCount: 1, nodes: [node()] } } },
      'reviewed',
    );
    expect(parsed.pulls[0]).toMatchObject({ reviewRequested: false, reviewedByViewer: true });
  });

  it('drops a malformed node and keeps the good ones', () => {
    const parsed = parseInboxPage(
      page([node({ headRefOid: 'not-a-sha' }), node({ number: 13 }), {}], []),
      'review',
    );
    expect(parsed.pulls.map((pull) => pull.number)).toEqual([13]);
  });

  it('tolerates fields GitHub refused to give', () => {
    const parsed = parseInboxPage(
      page([], [node({ commits: null, reviewThreads: 'x', author: null, additions: -1 })]),
      'mine',
    );
    expect(parsed.pulls[0]).toMatchObject({
      checks: null,
      failingChecks: 0,
      unresolvedThreads: null,
      author: 'ghost',
      additions: null,
      reviewRequested: false,
    });
  });

  it('drops an avatar address that is not a URL', () => {
    const parsed = parseInboxPage(
      page([node({ author: { login: 'alice', avatarUrl: 'not a url' } })], []),
      'review',
    );
    expect(parsed.pulls[0]?.avatars.map((person) => person.login)).toEqual(['carol', 'bob']);
  });

  it('marks a bot author', () => {
    const bot = parseInboxPage(
      page([node({ author: { __typename: 'Bot', login: 'renovate' } })], []),
      'review',
    );
    const suffixed = parseInboxPage(page([node({ author: { login: 'ci[bot]' } })], []), 'review');
    expect(bot.pulls[0]?.authorIsBot).toBe(true);
    expect(suffixed.pulls[0]?.authorIsBot).toBe(true);
  });

  it('reports a refused search and an unexpected answer without throwing', () => {
    expect(
      parseInboxPage({ data: null, errors: [{ message: 'Bad credentials' }] }, 'review').error,
    ).toBe('GitHub refused the search: Bad credentials');
    expect(parseInboxPage('nonsense', 'review').error).toBe(
      'GitHub sent an unexpected answer to the search.',
    );
    expect(
      parseInboxPage({ data: { viewer: null, review: null, mine: 7 } }, 'review'),
    ).toMatchObject({
      pulls: [],
      error: 'GitHub left part of the search unanswered.',
    });
  });

  it('notes a search with more results than it returned', () => {
    const body = page([node()], []);
    body.data.review.issueCount = 80;
    expect(parseInboxPage(body, 'review').truncated).toBe(true);
  });
});

describe('the inbox query', () => {
  it('splits many repositories into searches GitHub accepts', () => {
    const repos = Array.from({ length: 20 }, (_, index) => ({
      owner: 'acme-corporation',
      name: `service-number-${index}`,
    }));
    const chunks = repoChunks(repos, '2026-11-02');
    expect(chunks.flat()).toHaveLength(20);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      const search = /mine: search\(query: ("(?:[^"\\]|\\.)*")/.exec(
        inboxQuery(chunk, '2026-11-02'),
      );
      expect((JSON.parse(search![1]!) as string).length).toBeLessThanOrEqual(256);
    }
  });

  it('asks for review requests and own pull requests in every repository, and for own pull requests in the linked ones', () => {
    const searchOf = (query: string) =>
      JSON.parse(/search\(query: ("(?:[^"\\]|\\.)*")/.exec(query)![1]!) as string;
    const review = searchOf(globalQuery('review', '2026-11-02'));
    const mine = searchOf(inboxQuery([{ owner: 'acme', name: 'widgets' }], '2026-11-02'));
    expect(review).toContain('review-requested:@me');
    expect(review).toContain('updated:>=2026-11-02');
    expect(review).not.toContain('repo:');
    const reviewed = searchOf(globalQuery('reviewed', '2026-11-02'));
    expect(reviewed).toContain('reviewed-by:@me -author:@me');
    expect(reviewed).not.toContain('repo:');
    expect(mine).toContain('author:@me');
    expect(mine).toContain('repo:acme/widgets');
    const everyMine = searchOf(globalQuery('mine', '2026-11-02'));
    expect(everyMine).toContain('author:@me');
    expect(everyMine).not.toContain('repo:');
  });

  it('asks one search per query, a page at a time, and passes the cursor GitHub gave', () => {
    const first = globalQuery('review', '2026-11-02');
    expect(first).toMatch(/review: search\(.*first: 15\)/);
    expect(first).not.toContain('reviewed:');
    expect(first).not.toContain('after:');
    expect(globalQuery('reviewed', '2026-11-02', 'Y3Vyc29y"x')).toContain('after: "Y3Vyc29y\\"x"');
    const body = page([node()], []);
    expect(parseInboxPage(body, 'review').next).toBeNull();
    Object.assign(body.data.review, { pageInfo: { hasNextPage: true, endCursor: 'abc' } });
    expect(parseInboxPage(body, 'review').next).toBe('abc');
  });

  it('reads only the search it asked for', () => {
    const body = page([node()], [node({ number: 13 })]);
    expect(parseInboxPage(body, 'review').pulls.map((pull) => pull.number)).toEqual([12]);
    expect(parseInboxPage(body, 'mine').pulls.map((pull) => pull.number)).toEqual([13]);
    const mineOnly = { data: { viewer: { login: 'hazel' }, mine: { issueCount: 0, nodes: [] } } };
    expect(parseInboxPage(mineOnly, 'mine').error).toBeNull();
    expect(parseInboxPage(mineOnly, 'review').error).toBe(
      'GitHub left part of the search unanswered.',
    );
  });

  it('leaves out a repository name that could change the query', () => {
    const chunks = repoChunks(
      [
        { owner: 'acme', name: 'widgets' },
        { owner: 'acme', name: 'x") { evil }' },
      ],
      '2026-11-02',
    );
    expect(chunks).toEqual([[{ owner: 'acme', name: 'widgets' }]]);
  });
});

it('requests review text only for score goals on my PRs, keeping only head scores', () => {
  expect(globalQuery('mine', '2026-01-01', null, true)).toContain('body commit { oid }');
  expect(globalQuery('mine', '2026-01-01')).not.toContain('body commit { oid }');
  expect(globalQuery('review', '2026-01-01', null, true)).not.toContain('body commit { oid }');
  const score = (login: string, oid: string) => ({
    state: 'COMMENTED',
    author: { login, __typename: 'Bot' },
    commit: { oid },
    body: '### Confidence Score: 4/5',
  });
  const pull = node({
    latestReviews: {
      nodes: [
        score('current', HEAD),
        score('older', 'b'.repeat(40)),
        { ...score('gone', HEAD), state: 'DISMISSED' },
      ],
    },
  });
  expect(parseInboxPage(page([], [pull]), 'mine').pulls[0]?.scores).toEqual({ 'current[bot]': 4 });
});

it('recovers a current-head score hidden by a delayed review of an older commit', async () => {
  const bot = 'judge[bot]';
  const goals = { 'github.com/acme/widgets': { score: { bot, minimum: 5 }, cap: null } };
  const old = {
    state: 'COMMENTED',
    author: { login: 'judge', __typename: 'Bot' },
    commit: { oid: 'b'.repeat(40) },
    body: 'Score: 2/5',
  };
  const pull = node({ latestReviews: { nodes: [old], pageInfo: { hasNextPage: false } } });
  const connection = restConnection('token', 'github.com', async (_, path) => {
    const reviews = [HEAD, old.commit.oid].map((commit_id) => ({
      state: 'COMMENTED',
      user: { login: bot },
      commit_id,
      body: commit_id === HEAD ? 'Score: 5/5' : old.body,
    }));
    return {
      status: 200,
      data: path === '/graphql' ? page([], [pull]) : reviews,
      header: () => null,
    };
  });
  const result = await search(connection, () => '', 'mine', goals, new Map());
  expect(result.pulls[0]?.scores?.[bot]).toBe(5);
});

it('isolates failed review reads, bounds parallel lookups and reuses results within a refresh', async () => {
  const mine = Array.from({ length: 10 }, (_, i) =>
    node({
      number: i + 1,
      latestReviews: { nodes: [], pageInfo: { hasNextPage: i !== 9 } },
    }),
  );
  let active = 0,
    peak = 0,
    calls = 0;
  const connection = restConnection('token', 'github.com', async (_, path) => {
    if (path === '/graphql') return { status: 200, data: page([], mine), header: () => null };
    calls++;
    active++;
    peak = Math.max(peak, active);
    await Promise.resolve();
    active--;
    if (path.includes('/pulls/1/')) throw new Error('unreachable');
    const data = [
      { state: 'COMMENTED', user: { login: 'judge' }, commit_id: HEAD, body: 'Score: 5/5' },
    ];
    return { status: path.includes('/pulls/2/') ? 503 : 200, data, header: () => null };
  });
  const goals = { 'github.com/acme/widgets': { score: { bot: 'judge', minimum: 5 }, cap: null } };
  const reads = new Map<string, number | null | 'failed'>();
  for (const query of ['global', 'repo']) {
    const result = await search(connection, () => query, 'mine', goals, reads);
    expect(result.error).toBeNull();
    expect(result.pulls).toHaveLength(10);
    expect(result.pulls.map((p) => p.scores?.judge)).toEqual([
      undefined,
      undefined,
      5,
      5,
      5,
      5,
      5,
      5,
      5,
      undefined,
    ]);
  }
  expect(calls).toBe(9);
  expect(peak).toBe(3);
});

it('pauses score reads on backoff and retries with the other credential', async () => {
  const pulls = Array.from({ length: 7 }, (_, i) =>
    node({ number: i + 1, latestReviews: { nodes: [], pageInfo: { hasNextPage: true } } }),
  );
  const goals = { 'github.com/acme/widgets': { score: { bot: 'judge', minimum: 5 }, cap: null } };
  const reads = new Map<string, number | null | 'failed'>();
  let pausedCalls = 0;
  const run = async (method: 'token' | 'app') =>
    search(
      restConnection(method, 'github.com', async (_, path) => {
        if (path === '/graphql') return { status: 200, data: page([], pulls), header: () => null };
        if (method === 'token') {
          pausedCalls++;
          throw new GitHubBackoff('paused', Date.now() + 3000, method);
        }
        return {
          status: 200,
          data: [
            { state: 'COMMENTED', user: { login: 'judge' }, commit_id: HEAD, body: 'Score: 5/5' },
          ],
          header: () => null,
        };
      }),
      () => '',
      'mine',
      goals,
      reads,
    );
  const unavailable = await run('token');
  expect(pausedCalls).toBeLessThanOrEqual(3);
  expect(unavailable.pulls).toHaveLength(7);
  expect(unavailable.pulls.every((p) => p.scoreUnavailable)).toBe(true);
  const retried = await run('app');
  expect(retried.pulls.every((p) => p.scores?.judge === 5)).toBe(true);
});

it('retries only failed scores through a same-host user login without repeating search', async () => {
  const pulls = [1, 2, 3].map((number) =>
    node({ number, latestReviews: { nodes: [], pageInfo: { hasNextPage: true } } }),
  );
  const goals = { 'github.com/acme/widgets': { score: { bot: 'judge', minimum: 5 }, cap: null } };
  const token = restConnection('token', 'github.com', async (_, path) => {
    if (path === '/graphql') return { status: 200, data: page([], pulls), header: () => null };
    return { status: path.includes('/pulls/3/') ? 200 : 503, data: [], header: () => null };
  });
  const calls: string[] = [];
  const cli = restConnection('gh_cli', 'github.com', async (_, path) => {
    calls.push(path);
    const review = {
      state: 'COMMENTED',
      user: { login: 'judge' },
      commit_id: HEAD,
      body: 'Score: 5/5',
    };
    return { status: 200, data: path.includes('/pulls/1/') ? [review] : [], header: () => null };
  });
  const forbidden = async () => {
    calls.push('wrong credential');
    throw new Error('unexpected');
  };
  const others = [
    token,
    restConnection('gh_cli', 'other.example', forbidden),
    restConnection('app', 'github.com', forbidden),
    cli,
  ];
  const reads: Map<string, number | null | 'failed'> = new Map();
  for (const query of ['global', 'repo']) {
    const result = await search(token, () => query, 'mine', goals, reads, others);
    expect(result.pulls.map((p) => p.scores?.judge)).toEqual([5, undefined, undefined]);
    expect(result.pulls.some((p) => p.scoreUnavailable)).toBe(false);
  }
  expect(calls.sort()).toEqual([
    expect.stringContaining('/pulls/1/reviews'),
    expect.stringContaining('/pulls/2/reviews'),
  ]);
});
