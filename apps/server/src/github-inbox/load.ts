import { prFollowUpSettings } from '../persistence/pr-settings.ts';
import { cachedPulls } from './cached.ts';
import { accountScope } from './scope.ts';
import type {
  PrGoals,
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
import {
  distinctRepos,
  linkedRemote,
  linkedRepos,
  matchRepo,
  noteRepoNames,
  repoKey,
  type LinkedRepo,
  type SeenRepo,
} from '../projects/repo-identity.ts';
import {
  accountConnection,
  connectionFor,
  connectionsFor,
  gitHubReachability,
  type GitHubDeps,
} from '../ship/github/access.ts';
import type { GitHubConnection } from '../ship/github/connection.ts';
import { repoSlug, type RemoteRepo } from '../ship/remote.ts';
import { keysIn } from '../tickets/pull-ticket-keys.ts';
import { firstAnswer } from './fallback.ts';
import { inboxPulls, seenFlags, strongest, type InboxPull } from './group.ts';
import { groupWhenJudged, openBranches, inboxReadiness } from './ready.ts';
import {
  search,
  globalQuery,
  inboxQuery,
  type parseInboxPage,
  repoChunks,
  type InboxPart,
  type ScoreReads,
} from './search.ts';

const CACHE_MS = 2 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const MESSAGE_LIMIT = 200;
const TRUNCATED =
  'Showing the 50 most recently updated pull requests of a search. Open GitHub for the rest.';

interface HostedPull extends InboxPull {
  host: string;
}

export interface Snapshot {
  at: number;
  key: string;
  login: string | null;
  fetchedAt: string;
  pulls: HostedPull[];
  avatars: Map<string, string>;
  repoIds: Map<string, number>;
  problems: GithubInboxProblem[];
}

interface ConnectionGroup {
  connection: GitHubConnection;
  repos: RemoteRepo[];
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

const problemText = (error: unknown) =>
  (error instanceof Error ? error.message : 'GitHub could not be reached.').slice(0, MESSAGE_LIMIT);

async function groupByConnection(
  deps: GitHubDeps,
  repos: readonly RemoteRepo[],
  problems: GithubInboxProblem[],
): Promise<ConnectionGroup[]> {
  const groups = new Map<string, ConnectionGroup>();
  for (const entry of repos) {
    const connection = await connectionFor(deps, entry).catch(() => null);
    if (!connection) {
      problems.push({
        repo: repoSlug(entry),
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
  scores: boolean;
  reads: ScoreReads;
  goals: PrGoals;
  login: string | null;
  pulls: HostedPull[];
  failed: Set<string>;
  reviewFailed: Set<string>;
  avatars: Map<string, string>;
  repoIds: Map<string, number>;
  problems: GithubInboxProblem[];
}

type InboxPage = ReturnType<typeof parseInboxPage>;

function takePage(page: InboxPage, host: string, scope: string | null, into: Fetched): boolean {
  const known = into.problems.some(
    (problem) => problem.repo === scope && problem.message === page.error,
  );
  if (page.error && !known) into.problems.push({ repo: scope, message: page.error });
  if (page.truncated) into.problems.push({ repo: scope, message: TRUNCATED });
  into.login ??= page.viewer;
  for (const found of page.pulls) {
    for (const person of found.avatars) into.avatars.set(avatarKey(host, person.login), person.url);
    if (found.repoId) into.repoIds.set(repoKey(host, found.repo), found.repoId);
  }
  const pulls = inboxPulls(page.pulls, page.viewer);
  into.pulls.push(...pulls.map((pull) => ({ ...pull, host })));
  return page.error === null || page.pulls.length > 0;
}

async function fetchGroup(group: ConnectionGroup, since: string, into: Fetched): Promise<void> {
  const host = group.connection.host;
  const repos = group.repos.map((entry) => ({ owner: entry.owner, name: entry.name }));
  for (const chunk of repoChunks(repos, since)) {
    const keys = chunk.map((repo) => repoKey(host, `${repo.owner}/${repo.name}`));
    const scope = chunk.length === 1 ? `${chunk[0]!.owner}/${chunk[0]!.name}` : null;
    try {
      const page = await search(
        group.connection,
        (after) => inboxQuery(chunk, since, after, into.scores),
        'mine',
        into.goals,
        into.reads,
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
  repos: readonly RemoteRepo[],
): Promise<GitHubConnection[][]> {
  const byHost = new Map<string, GitHubConnection[]>();
  for (const entry of repos) {
    if (byHost.has(entry.host)) continue;
    const found = await connectionsFor(deps, entry).catch(() => []);
    const widestFirst = [
      ...found.filter((connection) => connection.method !== 'app'),
      ...found.filter((connection) => connection.method === 'app'),
    ];
    if (widestFirst.length > 0) byHost.set(entry.host, widestFirst);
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
      search(
        each,
        (after) => globalQuery(part, since, after, into.scores),
        part,
        into.goals,
        into.reads,
      ),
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
  repos: readonly RemoteRepo[],
  days: GithubInboxWindowDays,
  key: string,
  goals: PrGoals,
  previous: Snapshot | undefined,
): Promise<Snapshot> {
  const now = deps.now?.() ?? Date.now();
  const into: Fetched = {
    goals,
    reads: new Map(),
    scores: Object.values(goals).some((g) => !!g.score),
    login: null,
    pulls: [],
    failed: new Set(),
    reviewFailed: new Set(),
    avatars: new Map(),
    repoIds: new Map(),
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
  const prior = new Map(previous?.pulls.map((p) => [p.id, p]));
  for (const pull of fresh) {
    if (!pull.scoreUnavailable) continue;
    const last = prior.get(pull.id);
    if (last && last.host === pull.host && last.headSha === pull.headSha) pull.scores = last.scores;
  }
  if (fresh.some((p) => p.scoreUnavailable))
    into.problems.push({
      repo: null,
      message: 'Some review scores could not be refreshed. Spark will retry.',
    });
  const freshIds = new Set(fresh.map((pull) => pull.id));
  const stale = previous && into.failed.size > 0 && into.pulls.length === 0;
  return {
    at: now,
    key,
    login: into.login ?? previous?.login ?? null,
    fetchedAt: stale ? previous.fetchedAt : new Date(now).toISOString(),
    pulls: [...fresh, ...kept.filter((pull) => !freshIds.has(pull.id))],
    avatars: new Map([...(previous?.avatars ?? []), ...into.avatars]),
    repoIds: new Map([...(previous?.repoIds ?? []), ...into.repoIds]),
    problems: into.problems,
  };
}

const pullAddress = (pull: Pick<HostedPull, 'host' | 'repo' | 'number'>) => {
  const [owner = '', repo = ''] = pull.repo.split('/');
  return { host: pull.host, owner, repo, number: pull.number };
};

export async function decorate(
  deps: GitHubDeps,
  snapshot: Pick<Snapshot, 'pulls' | 'repoIds'>,
  linked: readonly LinkedRepo[],
): Promise<GithubInboxItem[]> {
  const keysOf = new Map(snapshot.pulls.map((pull) => [pull.id, keysIn(pull.headRef, pull.title)]));
  const ids = snapshot.pulls.map((pull) => pull.id);
  const [marks, chats, tickets, reviews, owned, settings] = await Promise.all([
    inboxSeenMarks(deps.db, deps.workspaceId, ids),
    chatsWatchingPulls(deps.db, deps.workspaceId, snapshot.pulls.map(pullAddress)),
    knownTicketsNamed(deps.db, deps.workspaceId, [...keysOf.values()].flat()),
    latestReviews(deps.db, deps.workspaceId, ids),
    openChatPulls(deps.db, deps.workspaceId),
    prFollowUpSettings(deps.db, deps.workspaceId),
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
    .map(({ host, scores, scoreUnavailable, ...pull }) => {
      const ticketKey = keysOf.get(pull.id)?.find((key) => tickets.has(key.toUpperCase()));
      const key = watchKey(pullAddress({ ...pull, host }));
      const chatPull = ownedBy.get(key);
      const ready = inboxReadiness(
        { ...pull, host, scores, scoreUnavailable },
        chatPull,
        settings,
        branches,
      );
      const group = ready ? groupWhenJudged(ready, pull.group) : pull.group;
      const match = matchRepo(linked, {
        host,
        slug: pull.repo,
        repoId: snapshot.repoIds.get(repoKey(host, pull.repo)) ?? null,
      });
      return {
        ...pull,
        group,
        projectId: match?.linked.projectId ?? null,
        folder: match ? linkedFolder(match.linked, match.clones) : null,
        conversationId: chats.get(key) ?? null,
        ticket: ticketKey ? (tickets.get(ticketKey.toUpperCase()) ?? null) : null,
        ...seenFlags(group, pull.headSha, marks.get(pull.id)),
        review: reviewSummary(reviews.get(pullKeyOf(pull.id)), pull.headSha),
        ready,
      };
    })
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function linkedFolder(linked: LinkedRepo, clones: number) {
  return { path: linked.displayPath, missing: linked.missing, clones };
}

function renamed(snapshot: Snapshot, linked: readonly LinkedRepo[]): SeenRepo[] {
  const seen = new Map<string, SeenRepo>();
  for (const pull of snapshot.pulls) {
    const repoId = snapshot.repoIds.get(repoKey(pull.host, pull.repo));
    if (repoId)
      seen.set(repoKey(pull.host, pull.repo), { host: pull.host, slug: pull.repo, repoId });
  }
  return [...seen.values()].filter((repo) =>
    linked.some(
      (entry) =>
        entry.repoId === repo.repoId && entry.host === repo.host && entry.slug !== repo.slug,
    ),
  );
}

async function inboxScope(deps: GitHubDeps, local = false, cli?: string | null) {
  const linked = await linkedRepos({
    db: deps.db,
    workspaceId: deps.workspaceId,
    github: local ? null : deps,
  }).catch(() => []);
  const chosen = distinctRepos(linked);
  const { goals } = await prFollowUpSettings(deps.db, deps.workspaceId);
  const key = [
    deps.workspaceId,
    await accountScope(deps, cli),
    ...Object.entries(goals)
      .filter(([k, g]) => g.score || k.includes('#'))
      .map(([k, g]) => k + '@' + (g.score?.bot ?? 'off'))
      .sort(),
    ...linked.map((entry) => `${entry.remoteKey}=${entry.projectId}`).sort(),
  ].join(',');
  return { linked, repos: chosen.map(linkedRemote), key, goals };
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

export async function localInboxScope(deps: GitHubDeps, cli: string | null) {
  return inboxScope(deps, true, cli);
}

export function liveInboxScope(deps: GitHubDeps, days: GithubInboxWindowDays) {
  return cacheFor(deps.db).get(days)?.key;
}
type LoadOptions = { refresh?: boolean; local?: boolean; reconcile?: boolean };

export async function loadGithubInbox(
  deps: GitHubDeps,
  options: LoadOptions = {},
): Promise<GithubInbox> {
  return (await loadInboxSnapshot(deps, options)).inbox;
}

export async function loadInboxSnapshot(
  deps: GitHubDeps,
  options: LoadOptions,
): Promise<{ inbox: GithubInbox; snapshot: Snapshot | null }> {
  const windowDays = await inboxWindowDays(deps.db, deps.workspaceId);
  const cache = cacheFor(deps.db);
  const prior = cache.get(windowDays);
  const reach = await gitHubReachability(deps);
  const empty = (connected: boolean) => ({
    snapshot: null,
    inbox: { connected, login: null, windowDays, fetchedAt: null, items: [], problems: [] },
  });
  if (!reach.saved && reach.ghLogin === null) return empty(false);
  const { linked, repos, key, goals } = await inboxScope(deps, !!options.local, reach.ghLogin);
  const now = deps.now?.() ?? Date.now();
  const fetchKey = `${windowDays}:${key}`;
  if (options.reconcile)
    await fetching
      .get(deps.db)
      ?.get(fetchKey)
      ?.catch(() => undefined);
  const hit = cache.get(windowDays);
  const usable =
    !options.reconcile &&
    hit &&
    hit.key === key &&
    (options.local || now - hit.at < CACHE_MS) &&
    (!options.refresh || hit !== prior);
  if (options.local && !options.refresh && !options.reconcile && !usable) {
    const saved = await cachedPulls(deps, key, windowDays);
    if (!saved) return empty(true);
    return {
      snapshot: null,
      inbox: { ...saved.inbox, items: await decorate(deps, saved, linked) },
    };
  }
  const snapshot = usable
    ? hit
    : await sharedFetch(deps.db, fetchKey, () =>
        fetchSnapshot(deps, repos, windowDays, key, goals, hit?.key === key ? hit : undefined),
      );
  cache.set(windowDays, snapshot);
  await noteRepoNames(deps.db, deps.workspaceId, renamed(snapshot, linked));
  return {
    snapshot,
    inbox: {
      connected: true,
      login: snapshot.login,
      windowDays,
      fetchedAt: snapshot.fetchedAt,
      items: await decorate(deps, snapshot, linked),
      repos: [...new Set(repos.map(repoSlug))],
      problems: snapshot.problems,
    },
  };
}
