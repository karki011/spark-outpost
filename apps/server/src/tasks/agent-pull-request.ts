import type { Db } from '../persistence/db.ts';
import { findTrackedPull } from '../persistence/tracked-pulls.ts';
import { readPullFacts, type PullFacts } from '../pr-follow-up/gather.ts';
import { pullAddress, trackChatPull } from '../pr-tracking/track.ts';
import { connectionFor, type GitHubDeps } from '../ship/github/access.ts';

export type GitHubAccess = Omit<GitHubDeps, 'db' | 'workspaceId'>;

export interface OpenedPull {
  url: string;
  head?: string | null | undefined;
  github?: GitHubAccess | undefined;
}

const LOOKUP_TIMEOUT_MS = 10_000;

function givingUpAfter<T>(ms: number, work: Promise<T>): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

interface Opener {
  conversation_id: string;
  workspace_id: string;
  provider: string;
  role: string | null;
}

async function factsOf(db: Db, opener: Opener, opened: OpenedPull): Promise<PullFacts | null> {
  const address = pullAddress(opened.url);
  if (!address || !opened.github) return null;
  const repo = { host: address.host, owner: address.owner, name: address.repo };
  const deps = { ...opened.github, db, workspaceId: opener.workspace_id };
  const connection = await connectionFor(deps, repo).catch(() => null);
  if (!connection) return null;
  return readPullFacts(connection, repo, address.number).catch(() => null);
}

async function trackedHere(db: Db, opener: Opener, url: string): Promise<boolean> {
  const address = pullAddress(url);
  if (!address) return false;
  const pull = await findTrackedPull(db, opener.workspace_id, address);
  return pull?.conversationId === opener.conversation_id;
}

export async function adoptAgentPullRequest(
  db: Db,
  runId: string,
  taskId: string | null,
  opened: OpenedPull,
): Promise<void> {
  const { rows } = await db.query<Opener>(
    `SELECT r.conversation_id, c.workspace_id, r.provider, r.role
     FROM runs r JOIN conversations c ON c.id = r.conversation_id WHERE r.id = $1`,
    [runId],
  );
  const opener = rows[0];
  if (!opener) return;
  const facts = opened.head
    ? null
    : await givingUpAfter(LOOKUP_TIMEOUT_MS, factsOf(db, opener, opened));
  const head = opened.head ?? facts?.head ?? null;
  if (head === null && (await trackedHere(db, opener, opened.url))) return;
  await trackChatPull(db, {
    conversationId: opener.conversation_id,
    url: opened.url,
    via: 'agent',
    by: opener.role ?? opener.provider,
    runId,
    taskId,
    head,
    ...(facts ? { base: facts.base, title: facts.title, draft: facts.draft } : {}),
  });
}
