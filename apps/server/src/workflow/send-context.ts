import path from 'node:path';
import type { ApprovalRequest } from '../approvals/decide.ts';
import type { OwnRepo } from '../approvals/own-repo.ts';
import { sendsContent } from '../approvals/secret-send.ts';
import type { Queryable } from '../persistence/db.ts';
import { prFollowUpSettings } from '../persistence/pr-settings.ts';
import { pickRemote } from '../ship/git.ts';
import { parseRemoteUrl, repoSlug, type RemoteRepo } from '../ship/remote.ts';
import { taskBranch } from './publish-context.ts';

interface OpenPull {
  number: number;
  branch: string;
  known_reviewers: string[];
}

type FollowUp = NonNullable<OwnRepo['followUp']>;

async function followUpOf(db: Queryable, runId: string): Promise<FollowUp> {
  const { rows } = await db.query<{ workspace_id: string }>(
    `SELECT c.workspace_id FROM runs r JOIN conversations c ON c.id = r.conversation_id
     WHERE r.id = $1`,
    [runId],
  );
  const workspaceId = rows[0]?.workspace_id;
  if (!workspaceId) return 'off';
  const settings = await prFollowUpSettings(db, workspaceId);
  if (!settings.enabled) return 'off';
  return settings.ask ? 'ask' : 'on';
}

async function ownOpenPulls(db: Queryable, runId: string, repo: RemoteRepo): Promise<OpenPull[]> {
  const { rows } = await db.query<OpenPull>(
    `SELECT w.number, w.branch, w.known_reviewers FROM pr_watches w
     JOIN runs r ON r.conversation_id = w.conversation_id
     WHERE r.id = $1 AND w.pr_state = 'open' AND w.follow_up AND w.task_id IS NOT NULL
       AND lower(w.host) = lower($2) AND lower(w.owner) = lower($3) AND lower(w.repo) = lower($4)
     ORDER BY w.created_at DESC`,
    [runId, repo.host, repo.owner, repo.name],
  );
  return rows;
}

async function followedPulls(db: Queryable, runId: string, repo: RemoteRepo) {
  const followUp = await followUpOf(db, runId);
  const pulls = followUp === 'on' ? await ownOpenPulls(db, runId, repo) : [];
  return { followUp, pulls };
}

async function ownBranch(db: Queryable, root: string): Promise<string | null> {
  const task = await taskBranch(db, root).catch(() => null);
  if (!task || task.protectedBranches.includes(task.branch)) return null;
  return task.branch;
}

function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

export function requestRoot(request: Pick<ApprovalRequest, 'roots' | 'cwd'>): string | null {
  const { cwd } = request;
  const holding = cwd ? request.roots.filter((root) => inside(root.path, cwd)) : [];
  const deepest = holding.toSorted((a, b) => b.path.length - a.path.length)[0];
  return (deepest ?? request.roots[0])?.path ?? null;
}

const NAMED_REPO =
  /(?:^|\s)(?:-R\s*|--repo(?:=|\s+))(?:[\w.-]+\/)?([\w.-]+\/[\w.-]+)(?=\s|$)|\brepos\/([\w.-]+\/[\w.-]+)\/|https?:\/\/[\w.-]+\/([\w.-]+\/[\w.-]+)\/pull\/\d+/g;

export function namedRepos(command: string): string[] {
  const named = [...command.matchAll(NAMED_REPO)].map(
    (match) => match[1] ?? match[2] ?? match[3] ?? '',
  );
  return [...new Set(named.map((slug) => slug.toLowerCase()))];
}

async function slugOf(root: string): Promise<string | null> {
  const remote = await pickRemote(root, null).catch(() => null);
  const hosted = remote ? parseRemoteUrl(remote.url) : null;
  return hosted ? repoSlug(hosted).toLowerCase() : null;
}

interface CommandRoot {
  path: string | null;
  byName: boolean;
}

async function commandRoot(request: ApprovalRequest): Promise<CommandRoot> {
  const usual = requestRoot(request);
  const named = namedRepos(request.command ?? '');
  if (named.length !== 1) return { path: usual, byName: false };
  for (const root of request.roots) {
    if (root.path !== usual && (await slugOf(root.path)) === named[0]) {
      return { path: root.path, byName: true };
    }
  }
  return { path: usual, byName: false };
}

export async function ownRepoFor(
  db: Queryable,
  runId: string,
  request: ApprovalRequest,
): Promise<OwnRepo | null> {
  const { path: root, byName } = await commandRoot(request);
  if (!root || !request.command || !sendsContent(request.command)) return null;
  const branch = await ownBranch(db, root);
  const remote = await pickRemote(root, byName ? null : branch).catch(() => null);
  const hosted = remote ? parseRemoteUrl(remote.url) : null;
  if (!hosted) return null;
  const followed = await followedPulls(db, runId, hosted).catch(() => null);
  const pulls = followed?.pulls ?? [];
  const pull = branch ? pulls.find((entry) => entry.branch === branch) : undefined;
  return {
    host: hosted.host.toLowerCase(),
    slug: repoSlug(hosted).toLowerCase(),
    branch,
    pull: pull?.number ?? null,
    reviewers: pull?.known_reviewers ?? [],
    replyPulls: pulls.map((entry) => entry.number),
    ...(followed ? { followUp: followed.followUp } : {}),
    ...(byName ? { byName } : {}),
  };
}
