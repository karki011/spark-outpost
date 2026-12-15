import type { IncomingMessage, ServerResponse } from 'node:http';
import { APP_LOGIN, fakeGitHubApp, type FakeGitHubApp } from './fake-github-app.ts';
import { inboxSearchAnswer, reviewPostAnswer, threadReplyAnswer } from './fake-github-inbox.ts';
import { reviewEditAnswer } from './fake-github-review-edits.ts';
import {
  listPullsAnswer,
  paged,
  pullJson,
  pullReadAnswer,
  resolvedThreadsAnswer,
} from './fake-github-reads.ts';

export const FAKE_GH_HEADER = 'x-fake-gh';
export const REJECTED_TOKEN_MARKER = 'rejected';
export const TOKEN_LOGIN = 'octo-token';
export const TOKEN_EXPIRY = '2026-12-31 00:00:00 UTC';

export interface FakePull {
  number: number;
  owner: string;
  repo: string;
  repoId?: number;
  title: string;
  body: string;
  head: string;
  base: string;
  draft: boolean;
  state: 'open' | 'closed';
  merged?: boolean;
  created_at?: string;
  labels?: string[];
  reviews?: {
    id?: number;
    user: { login: string };
    state: string;
    body?: string;
    commit_id?: string;
    submitted_at?: string;
    html_url?: string;
  }[];
  checkRuns?: { name?: string; status: string; conclusion: string | null }[];
  html_url: string;
  openedBy: string;
  openedByAvatar?: string;
  via: 'gh_cli' | 'token' | 'app';
  sha?: string;
  updated_at?: string;
  mergeable?: boolean | null;
  mergeable_state?: string;
  additions?: number;
  deletions?: number;
  files?: {
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch?: string;
  }[];
  reviewComments?: {
    id?: number;
    path: string;
    line: number | null;
    user: { login: string };
    body: string;
    in_reply_to_id?: number;
    pull_request_review_id?: number;
    side?: string;
    created_at?: string;
    html_url?: string;
    locked?: boolean;
  }[];
  resolvedComments?: number[];
  requestedReviewers?: string[];
  reviewDecision?: string;
  issueComments?: {
    id?: number;
    user: { login: string };
    body: string;
    created_at?: string;
    html_url?: string;
  }[];
  statuses?: { context: string; state: string }[];
  checks?: {
    id?: number;
    name: string;
    status: string;
    conclusion: string | null;
    html_url?: string;
    output?: { title?: string | null; summary?: string | null };
  }[];
}

export interface FakeGitHub {
  pulls: FakePull[];
  userRepos: string[];
  repoIds: Map<string, number>;
  app: FakeGitHubApp;
  requests: { method: string; path: string; via: FakePull['via'] | null }[];
  searchFailure: { status: number; message: string } | null;
  searchHold: Promise<void> | null;
  handle(req: IncomingMessage, res: ServerResponse, path: string): Promise<void>;
}

interface Caller {
  login: string;
  via: FakePull['via'];
  scopes: string | null;
}

function send(res: ServerResponse, status: number, body: unknown, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

function caller(req: IncomingMessage, app: FakeGitHubApp): Caller | null {
  const viaGh = req.headers[FAKE_GH_HEADER];
  if (typeof viaGh === 'string' && viaGh) return { login: viaGh, via: 'gh_cli', scopes: null };
  const auth = String(req.headers.authorization ?? '');
  const token = /^Bearer (\S+)$/.exec(auth)?.[1];
  if (!token || token.includes(REJECTED_TOKEN_MARKER)) return null;
  if (token.startsWith('ghu_')) {
    return app.loginFor(token) ? { login: APP_LOGIN, via: 'app', scopes: null } : null;
  }
  return { login: TOKEN_LOGIN, via: 'token', scopes: token.startsWith('ghp_') ? 'repo' : null };
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  try {
    return JSON.parse(text || '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
}

const REPOSITORY = /^\/repositories\/(\d+)$/;
const REPO = /^\/repos\/([^/]+)\/([^/]+)(\/pulls(?:\/(\d+))?)?(\/reviews)?$/;
const REPLY = /^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)\/comments\/(\d+)\/replies$/;

export function fakeGitHub(): FakeGitHub {
  const pulls: FakePull[] = [];
  const userRepos = ['acme/widgets', 'octo/notes'];
  const app = fakeGitHubApp();
  const requests: FakeGitHub['requests'] = [];

  const repoIds = new Map<string, number>();

  function repositoryAnswer(res: ServerResponse, id: number) {
    const found = [...repoIds].find(([, known]) => known === id);
    if (!found) return send(res, 404, { message: 'Not Found' });
    send(res, 200, { id, full_name: found[0], default_branch: 'main' });
  }

  function repoAnswer(res: ServerResponse, owner: string, repo: string) {
    if (repo === 'missing') return send(res, 404, { message: 'Not Found' });
    const id = repoIds.get(`${owner}/${repo}`);
    send(res, 200, {
      ...(id ? { id } : {}),
      full_name: `${owner}/${repo}`,
      default_branch: 'main',
      permissions: { push: !repo.includes('readonly'), pull: true },
    });
  }

  async function pullsAnswer(
    req: IncomingMessage,
    res: ServerResponse,
    who: Caller,
    match: RegExpExecArray,
    query: URLSearchParams,
  ) {
    const [, owner, repo, , number, reviews] = match as unknown as [
      string,
      string,
      string,
      string,
      string?,
      string?,
    ];
    if (req.method === 'GET' && number) {
      const pull = pulls.find(
        (entry) => entry.owner === owner && entry.repo === repo && entry.number === Number(number),
      );
      if (!pull) return send(res, 404, { message: 'Not Found' });
      if (reviews) return send(res, 200, paged(pull.reviews ?? [], query));
      return send(res, 200, pullJson(pull));
    }
    if (req.method === 'GET') {
      const answer = listPullsAnswer(pulls, owner, repo, query);
      return send(res, answer.status, answer.body);
    }
    const body = await readJson(req);
    if (req.method === 'POST' && number && reviews) {
      const answer = reviewPostAnswer(pulls, owner, repo, Number(number), who.login, body);
      return send(res, answer.status, answer.body);
    }
    if (req.method === 'PATCH' && number) {
      const pull = pulls.find((entry) => entry.number === Number(number) && entry.repo === repo);
      if (!pull) return send(res, 404, { message: 'Not Found' });
      pull.title = String(body.title ?? pull.title);
      pull.body = String(body.body ?? pull.body);
      return send(res, 200, pull);
    }
    if (req.method !== 'POST') return send(res, 405, { message: 'Method not allowed' });
    if (pulls.some((pull) => pull.repo === repo && pull.head === body.head)) {
      return send(res, 422, { message: 'A pull request already exists' });
    }
    const created: FakePull = {
      number: pulls.length + 1,
      owner,
      repo,
      title: String(body.title),
      body: String(body.body),
      head: String(body.head),
      base: String(body.base),
      draft: body.draft === true,
      state: 'open',
      html_url: `https://github.com/${owner}/${repo}/pull/${pulls.length + 1}`,
      openedBy: who.login,
      via: who.via,
    };
    pulls.push(created);
    send(res, 201, created);
  }

  const fake: FakeGitHub = {
    pulls,
    userRepos,
    repoIds,
    app,
    requests,
    searchFailure: null,
    searchHold: null,
    async handle(req, res, path) {
      const url = new URL(path, 'http://fake');
      const signIn = await app.login(req, url.pathname);
      if (signIn) return send(res, signIn.status, signIn.body);
      const who = caller(req, app);
      requests.push({ method: req.method ?? 'GET', path: url.pathname, via: who?.via ?? null });
      if (!who) return send(res, 401, { message: 'Bad credentials' });
      const installed =
        who.via === 'app' ? app.installations(url.pathname, url.searchParams) : null;
      if (installed) return send(res, installed.status, installed.body);
      if (url.pathname === '/user') {
        return send(
          res,
          200,
          { login: who.login },
          {
            'github-authentication-token-expiration': TOKEN_EXPIRY,
            ...(who.scopes ? { 'x-oauth-scopes': who.scopes } : {}),
          },
        );
      }
      if (url.pathname === '/user/repos') {
        const page = Number(url.searchParams.get('page') ?? 1);
        return send(res, 200, page === 1 ? userRepos.map((name) => ({ full_name: name })) : []);
      }
      const read =
        req.method === 'GET' ? pullReadAnswer(pulls, url.pathname, url.searchParams) : null;
      if (read) return send(res, read.status, read.body);
      if (req.method === 'POST' && url.pathname === '/graphql') {
        const body = await readJson(req);
        const search = inboxSearchAnswer(pulls, body, who.login);
        if (search && fake.searchHold) await fake.searchHold;
        if (search && fake.searchFailure) {
          return send(res, fake.searchFailure.status, { message: fake.searchFailure.message });
        }
        return send(res, 200, search ?? resolvedThreadsAnswer(pulls, body));
      }
      const reply = REPLY.exec(url.pathname);
      if (req.method === 'POST' && reply) {
        const [, owner, repo, number, commentId] = reply as unknown as string[];
        const answer = threadReplyAnswer(pulls, owner!, repo!, Number(number), Number(commentId), {
          login: who.login,
          body: await readJson(req),
        });
        return send(res, answer.status, answer.body);
      }
      const edit = reviewEditAnswer(pulls, req.method ?? 'GET', url.pathname, () => readJson(req));
      if (edit) {
        const answer = await edit;
        return send(res, answer.status, answer.body);
      }
      const repository = REPOSITORY.exec(url.pathname);
      if (repository) return repositoryAnswer(res, Number(repository[1]));
      const match = REPO.exec(url.pathname);
      if (!match) return send(res, 404, { message: 'Not Found' });
      if (!match[3]) return repoAnswer(res, match[1]!, match[2]!);
      return pullsAnswer(req, res, who, match, url.searchParams);
    },
  };
  return fake;
}
