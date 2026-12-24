import type { FakePull } from './fake-github.ts';

const SEARCH = (alias: string) => new RegExp(`${alias}: search\\(query: ("(?:[^"\\\\]|\\\\.)*")`);
const DEFAULT_SHA = 'e'.repeat(40);

interface Search {
  repos: Set<string>;
  since: string;
  first: number;
  offset: number;
  scores: boolean;
}

const PAGING = /^, type: ISSUE, first: (\d+)(?:, after: ("(?:[^"\\]|\\.)*"))?/;

function searchIn(query: string, alias: string): Search | null {
  const found = SEARCH(alias).exec(query);
  const literal = found?.[1];
  if (!found || !literal) return null;
  const text = JSON.parse(literal) as string;
  const repos = new Set([...text.matchAll(/repo:(\S+)/g)].map((match) => match[1]!));
  const paging = PAGING.exec(query.slice(found.index + found[0].length));
  const after = paging?.[2] ? (JSON.parse(paging[2]) as string) : null;
  return {
    repos,
    scores: query.includes('body commit { oid }'),
    since: /updated:>=(\S+)/.exec(text)?.[1] ?? '',
    first: Number(paging?.[1] ?? 100),
    offset: after === null ? 0 : Number(after.replace('cursor-', '')),
  };
}

function rollupState(pull: FakePull): string | null {
  const runs = pull.checkRuns ?? [];
  if (runs.length === 0) return null;
  if (runs.some((run) => run.conclusion === 'failure')) return 'FAILURE';
  if (runs.some((run) => run.status !== 'completed')) return 'PENDING';
  return 'SUCCESS';
}

function mergeFacts(pull: FakePull) {
  if (pull.mergeable_state === 'dirty')
    return { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' };
  if (pull.mergeable_state === 'behind')
    return { mergeable: 'MERGEABLE', mergeStateStatus: 'BEHIND' };
  return { mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' };
}

function viewerReview(pull: FakePull, login: string) {
  const own = (pull.reviews ?? []).filter((review) => review.user.login === login);
  return own.length > 0 ? { state: own.at(-1)!.state } : null;
}

function node(pull: FakePull, login: string, scores: boolean) {
  const resolved = new Set(pull.resolvedComments ?? []);
  const roots = (pull.reviewComments ?? []).filter((comment) => !comment.in_reply_to_id);
  const state = rollupState(pull);
  return {
    number: pull.number,
    title: pull.title,
    url: pull.html_url,
    isDraft: pull.draft,
    updatedAt: pull.updated_at ?? new Date().toISOString(),
    createdAt: pull.created_at ?? pull.updated_at ?? new Date().toISOString(),
    headRefName: pull.head,
    baseRefName: pull.base,
    bodyText: pull.body,
    labels: { nodes: (pull.labels ?? []).map((name) => ({ name, color: '0e8a16' })) },
    assignees: { nodes: [] },
    comments: { totalCount: 0 },
    headRefOid: pull.sha ?? DEFAULT_SHA,
    additions: pull.additions ?? null,
    deletions: pull.deletions ?? null,
    changedFiles: pull.files?.length ?? null,
    reviewDecision: pull.reviewDecision ?? null,
    ...mergeFacts(pull),
    repository: {
      nameWithOwner: `${pull.owner}/${pull.repo}`,
      ...(pull.repoId ? { databaseId: pull.repoId } : {}),
    },
    author: {
      __typename: 'User',
      login: pull.openedBy,
      ...(pull.openedByAvatar ? { avatarUrl: pull.openedByAvatar } : {}),
    },
    reviewRequests: {
      nodes: (pull.requestedReviewers ?? []).map((login) => ({ requestedReviewer: { login } })),
    },
    latestReviews: {
      ...(scores ? { pageInfo: { hasNextPage: (pull.reviews?.length ?? 0) > 20 } } : {}),
      nodes: (pull.reviews ?? []).slice(0, 20).map((review) => ({
        ...(scores ? { body: review.body, commit: { oid: review.commit_id } } : {}),
        state: review.state,
        author: { login: review.user.login },
      })),
    },
    viewerLatestReview: viewerReview(pull, login),
    reviewThreads: {
      nodes: roots.map((comment) => ({
        isResolved: comment.id !== undefined && resolved.has(comment.id),
      })),
    },
    commits: {
      nodes: [
        {
          commit: {
            statusCheckRollup: state
              ? {
                  state,
                  contexts: {
                    nodes: (pull.checkRuns ?? []).map((run) => ({
                      status: run.status.toUpperCase(),
                      conclusion: run.conclusion?.toUpperCase() ?? null,
                    })),
                  },
                }
              : null,
          },
        },
      ],
    },
  };
}

function matching(
  pulls: readonly FakePull[],
  search: Search,
  login: string,
  include: (pull: FakePull) => boolean,
) {
  const nodes = pulls
    .filter((pull) => pull.state === 'open')
    .filter((pull) => search.repos.size === 0 || search.repos.has(`${pull.owner}/${pull.repo}`))
    .filter((pull) => (pull.updated_at ?? '9999').slice(0, 10) >= search.since)
    .filter(include)
    .map((pull) => node(pull, login, search.scores));
  const end = search.offset + search.first;
  return {
    issueCount: nodes.length,
    pageInfo: { hasNextPage: end < nodes.length, endCursor: `cursor-${end}` },
    nodes: nodes.slice(search.offset, end),
  };
}

export function inboxSearchAnswer(
  pulls: readonly FakePull[],
  body: Record<string, unknown>,
  login: string,
): unknown {
  const query = String(body.query ?? '');
  const review = searchIn(query, 'review');
  const mine = searchIn(query, 'mine');
  const reviewed = searchIn(query, 'reviewed');
  if (!review && !mine && !reviewed) return null;
  return {
    data: {
      viewer: { login },
      ...(review
        ? {
            review: matching(pulls, review, login, (pull) =>
              (pull.requestedReviewers ?? []).includes(login),
            ),
          }
        : {}),
      ...(mine ? { mine: matching(pulls, mine, login, (pull) => pull.openedBy === login) } : {}),
      ...(reviewed
        ? {
            reviewed: matching(
              pulls,
              reviewed,
              login,
              (pull) =>
                pull.openedBy !== login &&
                (pull.reviews ?? []).some((entry) => entry.user.login === login),
            ),
          }
        : {}),
    },
  };
}

interface FakeAnswer {
  status: number;
  body: unknown;
}

function findPull(pulls: readonly FakePull[], owner: string, repo: string, number: number) {
  return pulls.find((pull) => pull.owner === owner && pull.repo === repo && pull.number === number);
}

const REVIEW_STATES: Record<string, string> = { COMMENT: 'COMMENTED', APPROVE: 'APPROVED' };

export function reviewPostAnswer(
  pulls: readonly FakePull[],
  owner: string,
  repo: string,
  number: number,
  login: string,
  body: Record<string, unknown>,
): FakeAnswer {
  const pull = findPull(pulls, owner, repo, number);
  if (!pull) return { status: 404, body: { message: 'Not Found' } };
  const state = REVIEW_STATES[String(body.event)];
  if (!state) return { status: 422, body: { message: 'Unsupported event' } };
  const reviews = (pull.reviews ??= []);
  const id = 9000 + reviews.length;
  const html_url = `${pull.html_url}#pullrequestreview-${id}`;
  reviews.push({
    id,
    user: { login },
    state,
    body: String(body.body ?? ''),
    commit_id: String(body.commit_id ?? ''),
    html_url,
  });
  const inline = Array.isArray(body.comments) ? (body.comments as Record<string, unknown>[]) : [];
  for (const comment of inline) {
    const comments = (pull.reviewComments ??= []);
    const commentId = 8000 + comments.length;
    comments.push({
      id: commentId,
      path: String(comment.path),
      line: Number(comment.line),
      ...(comment.side === undefined ? {} : { side: String(comment.side) }),
      user: { login },
      body: String(comment.body ?? ''),
      pull_request_review_id: id,
      html_url: `${pull.html_url}#discussion_r${commentId}`,
    });
  }
  return { status: 200, body: { id, html_url } };
}

export function threadReplyAnswer(
  pulls: readonly FakePull[],
  owner: string,
  repo: string,
  number: number,
  commentId: number,
  reply: { login: string; body: Record<string, unknown> },
): FakeAnswer {
  const pull = findPull(pulls, owner, repo, number);
  const root = pull?.reviewComments?.find((comment) => comment.id === commentId);
  if (!pull || !root) return { status: 404, body: { message: 'Not Found' } };
  const id = 7000 + (pull.reviewComments ?? []).length;
  const html_url = `${pull.html_url}#discussion_r${id}`;
  pull.reviewComments!.push({
    id,
    path: root.path,
    line: root.line,
    user: { login: reply.login },
    body: String(reply.body.body ?? ''),
    in_reply_to_id: commentId,
    html_url,
  });
  return { status: 201, body: { id, html_url } };
}
