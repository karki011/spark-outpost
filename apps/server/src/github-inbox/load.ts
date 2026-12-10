import { z } from 'zod';
import type {
  GithubInbox,
  GithubInboxItem,
  GithubInboxProblem,
  GithubInboxWindowDays,
} from '@spark-outpost/contracts';
import { pullKeyOf, reviewSummary } from './review/decide.ts';
import { latestReviews } from './review/views.ts';
import type { Db } from '../persistence/db.ts';
import {
  chatsWatchingPulls,
  inboxSeenMarks,
  inboxWindowDays,
  knownTicketsNamed,
  openChatPulls,
  watchKey,
} from '../persistence/github-inbox.ts';
import { listProjects } from '../projects/projects.ts';
import {
  accountConnection,
  connectionFor,
  connectionsFor,
  gitHubReachability,
  type GitHubDeps,
} from '../ship/github/access.ts';
import type { GitHubConnection } from '../ship/github/connection.ts';
import { repoSlug } from '../ship/remote.ts';
import { projectRepos, repoKey, type ProjectRepo } from '../tickets/github-pulls.ts';
import { keysIn } from '../tickets/pull-ticket-keys.ts';
import { firstAnswer } from './fallback.ts';
import { inboxPulls, seenFlags, strongest, type InboxPull } from './group.ts';
import { groupWhenJudged, judgedBySpark, openBranches, readiness, stackedOn } from './ready.ts';
import {
  globalQuery,
  inboxQuery,
  MAX_RESULTS,
  parseInboxPage,
  repoChunks,
  type InboxPart,
} from './search.ts';

const CACHE_MS = 2 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const MESSAGE_LIMIT = 200;
const TRUNCATED =
  'Showing the 50 most recently updated pull requests of a search. Open GitHub for the rest.';

interface HostedPull extends InboxPull {
  host: string;
}

interface Snapshot {
  at: number;
  key: string;
  login: string | null;
  fetchedAt: string;
  pulls: HostedPull[];
  avatars: Map<string, string>;
  problems: GithubInboxProblem[];
}

interface ConnectionGroup {
  connection: GitHubConnection;
  repos: ProjectRepo[];
}

const snapshots = new WeakMap<Db, Map<GithubInboxWindowDays, Snapshot>>();
const fetching = new WeakMap<Db, Map<string, Promise<Snapshot>>>();

function sharedFetch(db: Db, key: string, start: () => Promise<Snapshot>): Promise<Snapshot> {
  const running = fetching.get(db) ?? new Map<string, Promise<Snapshot>>();
  fetching.set(db, running);
  const found = running.get(key);
  if (found) return found;
  const started = start().finally(() => running.delete(key));
  running.set(key, started);
  return started;
}

function cacheFor(db: Db): Map<GithubInboxWindowDays, Snapshot> {
  const found = snapshots.get(db);
  if (found) return found;
  const created = new Map<GithubInboxWindowDays, Snapshot>();
  snapshots.set(db, created);
  return created;
}

const slugOf = (entry: ProjectRepo) => repoSlug(entry.repo);
const problemText = (error: unknown) =>
  (error instanceof Error ? error.message : 'GitHub could not be reached.').slice(0, MESSAGE_LIMIT);

async function groupByConnection(
  deps: GitHubDeps,
  repos: readonly ProjectRepo[],
  problems: GithubInboxProblem[],
): Promise<ConnectionGroup[]> {
  const groups = new Map<string, ConnectionGroup>();
  for (const entry of repos) {
    const connection = await connectionFor(deps, entry.repo).catch(() => null);
    if (!connection) {
      problems.push({
        repo: slugOf(entry),
        message: 'No GitHub connection reaches this repository.',
      });
      continue;
    }
    const key = `${connection.method}:${connection.host}`;
    const group = groups.get(key) ?? { connection, repos: [] };
    group.repos.push(entry);
    groups.set(key, group);
  }
  return [...groups.values()];
}

interface Fetched {
  login: string | null;
  pulls: HostedPull[];
  failed: Set<string>;
  reviewFailed: Set<string>;
  avatars: Map<string, string>;
  problems: GithubInboxProblem[];
}

type InboxPage = ReturnType<typeof parseInboxPage>;

async function search(
  connection: GitHubConnection,
  queryAfter: (after: string | null) => string,
  part: InboxPart,
): Promise<InboxPage> {
  const found: InboxPage = { viewer: null, pulls: [], truncated: false, next: null, error: null };
  let after: string | null = null;
  do {
    const query = queryAfter(after);
    const body = await connection.post(
      '/graphql',
      { query },
      z.unknown(),
      'searching pull requests',
    );
    const page = parseInboxPage(body, part);
    found.viewer ??= page.viewer;
    found.pulls.push(...page.pulls);
    found.error = page.error;
    after = page.next;
  } while (after !== null && found.error === null && found.pulls.length < MAX_RESULTS);
  found.truncated = after !== null && found.error === null;
  return found;
}

function takePage(page: InboxPage, host: string, scope: string | null, into: Fetched): boolean {
  const known = into.problems.some(
    (problem) => problem.repo === scope && problem.message === page.error,
  );
  if (page.error && !known) into.problems.push({ repo: scope, message: page.error });
  if (page.truncated) into.problems.push({ repo: scope, message: TRUNCATED });
  into.login ??= page.viewer;
  for (const found of page.pulls) {
    for (const person of found.avatars) into.avatars.set(avatarKey(host, person.login), person.url);
  }
  const pulls = inboxPulls(page.pulls, page.viewer);
  into.pulls.push(...pulls.map((pull) => ({ ...pull, host })));
  return page.error === null || page.pulls.length > 0;
}

async function fetchGroup(group: ConnectionGroup, since: string, into: Fetched): Promise<void> {
  const host = group.connection.host;
  const repos = group.repos.map((entry) => ({ owner: entry.repo.owner, name: entry.repo.name }));
  for (const chunk of repoChunks(repos, since)) {
    const keys = chunk.map((repo) => repoKey(host, `${repo.owner}/${repo.name}`));
    const scope = chunk.length === 1 ? `${chunk[0]!.owner}/${chunk[0]!.name}` : null;
    try {
      const page = await search(
        group.connection,
        (after) => inboxQuery(chunk, since, after),
        'mine',
      );
      if (!takePage(page, host, scope, into)) keys.forEach((key) => into.failed.add(key));
    } catch (error) {
      into.problems.push({ repo: scope, message: problemText(error) });
      keys.forEach((key) => into.failed.add(key));
    }
  }
}

async function reviewConnections(
  deps: GitHubDeps,
  repos: readonly ProjectRepo[],
): Promise<GitHubConnection[][]> {
  const byHost = new Map<string, GitHubConnection[]>();
  for (const entry of repos) {
    if (byHost.has(entry.repo.host)) continue;
    const found = await connectionsFor(deps, entry.repo).catch(() => []);
    const widestFirst = [
      ...found.filter((connection) => connection.method !== 'app'),
      ...found.filter((connection) => connection.method === 'app'),
    ];
    if (widestFirst.length > 0) byHost.set(entry.repo.host, widestFirst);
  }
  const account = await accountConnection(deps).catch(() => null);
  if (account && !byHost.has(account.host)) byHost.set(account.host, [account]);
  return [...byHost.values()];
}

const GLOBAL_PARTS: readonly InboxPart[] = ['review', 'reviewed', 'mine'];

const reviewKey = (host: string, part: InboxPart) => `${host}:${part}`;

function globalPartOf(pull: HostedPull): InboxPart {
  if (pull.mine) return 'mine';
  return pull.group === 'review_requested' ? 'review' : 'reviewed';
}

const askingAs = (connections: readonly GitHubConnection[], part: InboxPart) =>
  part === 'mine' ? connections.filter((connection) => connection.method !== 'app') : connections;

async function fetchGlobalPart(
  allConnections: readonly GitHubConnection[],
  part: InboxPart,
  since: string,
  into: Fetched,
): Promise<void> {
  const connections = askingAs(allConnections, part);
  if (connections.length === 0) return;
  const host = connections[0]!.host;
  try {
    const { connection, answer: page } = await firstAnswer(connections, (each) =>
      search(each, (after) => globalQuery(part, since, after), part),
    );
    if (!takePage(page, connection.host, null, into)) {
      into.reviewFailed.add(reviewKey(connection.host, part));
    }
  } catch (error) {
    const message = problemText(error);
    if (!into.problems.some((problem) => problem.repo === null && problem.message === message)) {
      into.problems.push({ repo: null, message });
    }
    into.reviewFailed.add(reviewKey(host, part));
  }
}

function sinceDate(now: number, days: GithubInboxWindowDays): string {
  return new Date(now - days * DAY_MS).toISOString().slice(0, 10);
}

async function fetchSnapshot(
  deps: GitHubDeps,
  repos: readonly ProjectRepo[],
  days: GithubInboxWindowDays,
  key: string,
  previous: Snapshot | undefined,
): Promise<Snapshot> {
  const now = deps.now?.() ?? Date.now();
  const into: Fetched = {
    login: null,
    pulls: [],
    failed: new Set(),
    reviewFailed: new Set(),
    avatars: new Map(),
    problems: [],
  };
  const groups = await groupByConnection(deps, repos, into.problems);
  const since = sinceDate(now, days);
  for (const connections of await reviewConnections(deps, repos)) {
    await Promise.all(GLOBAL_PARTS.map((part) => fetchGlobalPart(connections, part, since, into)));
  }
  for (const group of groups) await fetchGroup(group, since, into);
  const kept = (previous?.pulls ?? []).filter(
    (pull) =>
      into.failed.has(repoKey(pull.host, pull.repo)) ||
      into.reviewFailed.has(reviewKey(pull.host, globalPartOf(pull))),
  );
  const fresh = strongest(into.pulls);
  const freshIds = new Set(fresh.map((pull) => pull.id));
  const stale = previous && into.failed.size > 0 && into.pulls.length === 0;
  return {
    at: now,
    key,
    login: into.login ?? previous?.login ?? null,
    fetchedAt: stale ? previous.fetchedAt : new Date(now).toISOString(),
    pulls: [...fresh, ...kept.filter((pull) => !freshIds.has(pull.id))],
    avatars: new Map([...(previous?.avatars ?? []), ...into.avatars]),
    problems: into.problems,
  };
}

const pullAddress = (pull: Pick<HostedPull, 'host' | 'repo' | 'number'>) => {
  const [owner = '', repo = ''] = pull.repo.split('/');
  return { host: pull.host, owner, repo, number: pull.number };
};

async function decorate(
  deps: GitHubDeps,
  snapshot: Snapshot,
  repos: readonly ProjectRepo[],
): Promise<GithubInboxItem[]> {
  const projectOf = new Map(
    repos.map((entry) => [repoKey(entry.repo.host, slugOf(entry)), entry.projectId]),
  );
  const keysOf = new Map(snapshot.pulls.map((pull) => [pull.id, keysIn(pull.headRef, pull.title)]));
  const ids = snapshot.pulls.map((pull) => pull.id);
  const [marks, chats, tickets, reviews, owned] = await Promise.all([
    inboxSeenMarks(deps.db, deps.workspaceId, ids),
    chatsWatchingPulls(deps.db, deps.workspaceId, snapshot.pulls.map(pullAddress)),
    knownTicketsNamed(deps.db, deps.workspaceId, [...keysOf.values()].flat()),
    latestReviews(deps.db, deps.workspaceId, ids),
    openChatPulls(deps.db, deps.workspaceId),
  ]);
  const ownedBy = new Map(owned.map((entry) => [watchKey(entry.pull), entry]));
  const branches = openBranches([
    ...owned.map(({ pull }) => ({
      host: pull.host,
      repo: `${pull.owner}/${pull.repo}`,
      number: pull.number,
      headRef: pull.branch,
    })),
    ...snapshot.pulls,
  ]);
  return snapshot.pulls
    .map(({ host, ...pull }) => {
      const ticketKey = keysOf.get(pull.id)?.find((key) => tickets.has(key.toUpperCase()));
      const key = watchKey(pullAddress({ ...pull, host }));
      const chatPull = ownedBy.get(key);
      const ready = judgedBySpark(chatPull, pull.mine)
        ? readiness(chatPull, {
            headSha: pull.headSha,
            conflict: pull.conflict,
            behind: pull.behind,
            stackedOn: stackedOn({ ...pull, host }, branches),
          })
        : null;
      const group = ready ? groupWhenJudged(ready, pull.group) : pull.group;
      return {
        ...pull,
        group,
        projectId: projectOf.get(repoKey(host, pull.repo)) ?? null,
        conversationId: chats.get(key) ?? null,
        ticket: ticketKey ? (tickets.get(ticketKey.toUpperCase()) ?? null) : null,
        ...seenFlags(group, pull.headSha, marks.get(pull.id)),
        review: reviewSummary(reviews.get(pullKeyOf(pull.id)), pull.headSha),
        ready,
      };
    })
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

async function inboxScope(deps: GitHubDeps) {
  const projects = await listProjects(deps.db, deps.workspaceId).catch(() => []);
  const repos = await projectRepos(projects);
  const key = [
    deps.workspaceId,
    ...repos.map((entry) => `${repoKey(entry.repo.host, slugOf(entry))}=${entry.projectId}`),
  ].join(',');
  return { repos, key };
}

const avatarKey = (host: string, login: string) => `${host.toLowerCase()} ${login.toLowerCase()}`;

export function inboxAvatarUrl(db: Db, host: string, login: string): string | null {
  for (const snapshot of cacheFor(db).values()) {
    const found = snapshot.avatars.get(avatarKey(host, login));
    if (found) return found;
  }
  return null;
}

export async function currentInboxPull(
  deps: GitHubDeps,
  id: string,
): Promise<{ host: string; repo: string; number: number } | null> {
  const windowDays = await inboxWindowDays(deps.db, deps.workspaceId);
  const snapshot = cacheFor(deps.db).get(windowDays);
  if (!snapshot || snapshot.key !== (await inboxScope(deps)).key) return null;
  const found = snapshot.pulls.find((pull) => pull.id === id);
  return found ? { host: found.host, repo: found.repo, number: found.number } : null;
}

export async function loadGithubInbox(
  deps: GitHubDeps,
  options: { refresh?: boolean } = {},
): Promise<GithubInbox> {
  const windowDays = await inboxWindowDays(deps.db, deps.workspaceId);
  const reach = await gitHubReachability(deps).catch(() => ({ saved: false, ghLogin: null }));
  if (!reach.saved && reach.ghLogin === null) {
    return { connected: false, login: null, windowDays, fetchedAt: null, items: [], problems: [] };
  }
  const { repos, key } = await inboxScope(deps);
  const cache = cacheFor(deps.db);
  const now = deps.now?.() ?? Date.now();
  const hit = cache.get(windowDays);
  const usable = hit && hit.key === key && now - hit.at < CACHE_MS && !options.refresh;
  const snapshot = usable
    ? hit
    : await sharedFetch(deps.db, `${windowDays}:${key}`, () =>
        fetchSnapshot(deps, repos, windowDays, key, hit?.key === key ? hit : undefined),
      );
  cache.set(windowDays, snapshot);
  return {
    connected: true,
    login: snapshot.login,
    windowDays,
    fetchedAt: snapshot.fetchedAt,
    items: await decorate(deps, snapshot, repos),
    repos: [...new Set(repos.map(slugOf))],
    problems: snapshot.problems,
  };
}
