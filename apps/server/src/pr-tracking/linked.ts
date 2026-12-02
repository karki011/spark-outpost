import type { TaskLink, TaskLinkPull } from '@spark-outpost/contracts';
import type { Db, Queryable } from '../persistence/db.ts';
import { findTrackedPull, type TrackedPull } from '../persistence/tracked-pulls.ts';
import { chatRepoOf, chatRepos, type ChatRepo } from './chat-repos.ts';
import { pullAddress, trackChatPull } from './track.ts';
import { POLL_CHANNEL } from './refresh.ts';

export type TrackLinked =
  | { kind: 'tracked'; pull: TrackedPull }
  | { kind: 'elsewhere'; openedIn: { conversationId: string; title: string } }
  | { kind: 'refused'; reason: string };

const NOT_A_PULL = 'That link is not a GitHub pull request.';
const NOT_HERE = 'That pull request is not in one of this chat’s repositories.';

async function workspaceOf(db: Queryable, conversationId: string): Promise<string | null> {
  const { rows } = await db.query<{ workspace_id: string }>(
    'SELECT workspace_id FROM conversations WHERE id = $1',
    [conversationId],
  );
  return rows[0]?.workspace_id ?? null;
}

async function chatTitle(db: Queryable, conversationId: string): Promise<string> {
  const { rows } = await db.query<{ title: string | null }>(
    'SELECT title FROM conversations WHERE id = $1',
    [conversationId],
  );
  return rows[0]?.title?.trim() || 'another chat';
}

async function ownerElsewhere(
  db: Queryable,
  pull: TrackedPull | null,
  conversationId: string,
): Promise<TaskLinkPull['openedIn']> {
  if (!pull || pull.conversationId === conversationId) return null;
  return { conversationId: pull.conversationId, title: await chatTitle(db, pull.conversationId) };
}

export async function linkedPullFacts(
  db: Queryable,
  conversationId: string,
  links: readonly TaskLink[],
): Promise<TaskLink[]> {
  const pulls = links.filter((link) => link.kind === 'pr' && pullAddress(link.url) !== null);
  const workspaceId = pulls.length > 0 ? await workspaceOf(db, conversationId) : null;
  if (!workspaceId) return [...links];
  let repos: ChatRepo[] | null = null;
  const facts = new Map<string, TaskLinkPull>();
  for (const link of pulls) {
    const address = pullAddress(link.url)!;
    const tracked = await findTrackedPull(db, workspaceId, address);
    repos ??= await chatRepos(db, conversationId);
    facts.set(link.id, {
      openedIn: await ownerElsewhere(db, tracked, conversationId),
      trackable: tracked === null && chatRepoOf(repos, address) !== null,
    });
  }
  return links.map((link) => {
    const pull = facts.get(link.id);
    return pull ? { ...link, pull } : link;
  });
}

export async function trackLinkedPull(
  db: Db,
  conversationId: string,
  url: string,
): Promise<TrackLinked> {
  const address = pullAddress(url);
  if (!address) return { kind: 'refused', reason: NOT_A_PULL };
  const workspaceId = await workspaceOf(db, conversationId);
  if (!workspaceId) return { kind: 'refused', reason: NOT_HERE };
  if (chatRepoOf(await chatRepos(db, conversationId), address) === null) {
    return { kind: 'refused', reason: NOT_HERE };
  }
  const tracked = await trackChatPull(db, {
    conversationId,
    url,
    via: 'linked',
    by: null,
    runId: null,
    taskId: null,
  });
  const pull = tracked?.pull ?? (await findTrackedPull(db, workspaceId, address));
  if (!pull) return { kind: 'refused', reason: NOT_HERE };
  const openedIn = await ownerElsewhere(db, pull, conversationId);
  if (openedIn) return { kind: 'elsewhere', openedIn };
  if (tracked?.created) await db.query('SELECT pg_notify($1, $2)', [POLL_CHANNEL, '']);
  return { kind: 'tracked', pull };
}
