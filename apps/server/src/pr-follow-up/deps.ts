import type { IntakeDeps } from '../advisor/jev-types.ts';
import { gatedChatTarget } from '../api/run-target.ts';
import { sendInTransaction, type RunTarget } from '../persistence/conversations.ts';
import { withTransaction, type Db, type DbClient } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { isSettledThread } from '../persistence/thread-settle.ts';
import { requireCurrentGoal } from '../persistence/pr-settings.ts';
import type { Watch } from '../persistence/pr-watches.ts';
import { lockChat } from '../persistence/task-asks.ts';
import { connectionFor, type GitHubDeps } from '../ship/github/access.ts';
import type { GitHubConnection } from '../ship/github/connection.ts';
import type { ShipDeps } from '../ship/prepare.ts';
import { SETTLED_LINE } from './rounds.ts';

export interface FollowUpDeps {
  db: Db;
  github: Omit<GitHubDeps, 'db' | 'workspaceId'>;
  branchPrefix: string;
  jev?: IntakeDeps | null;
  connect?: (workspaceId: string, host: string) => Promise<GitHubConnection | null>;
  startRound?: (watch: Watch, content: string, client: DbClient) => Promise<string>;
  prepareCheckout?: (from: string, copy: string) => Promise<unknown>;
  now?: () => Date;
  signal?: AbortSignal;
}

export function shipDepsOf(deps: FollowUpDeps, workspaceId: string): ShipDeps {
  return { ...deps.github, db: deps.db, workspaceId, branchPrefix: deps.branchPrefix };
}

export function connectTo(
  deps: FollowUpDeps,
  watch: Pick<Watch, 'workspaceId' | 'host' | 'owner' | 'repo'>,
): Promise<GitHubConnection | null> {
  if (deps.connect) return deps.connect(watch.workspaceId, watch.host);
  return connectionFor(
    { ...deps.github, db: deps.db, workspaceId: watch.workspaceId },
    { host: watch.host, owner: watch.owner, name: watch.repo },
  );
}

export const nowOf = (deps: FollowUpDeps) => deps.now?.() ?? new Date();

export function roundResumeKey(watchId: string): string {
  return `pr-follow-up:${watchId}`;
}

type RecordStart = (client: DbClient, runId: string) => Promise<void>;

export async function startRoundWith(
  db: Db,
  watch: Pick<Watch, 'id' | 'conversationId' | 'goalGeneration'>,
  content: string,
  target: RunTarget,
  record?: RecordStart,
): Promise<string> {
  return withTransaction(db, async (client) => {
    await lockChat(client, watch.conversationId);
    if (await isSettledThread(client, watch.conversationId)) throw new Error(SETTLED_LINE);
    if (watch.goalGeneration !== undefined) await requireCurrentGoal(client, watch);
    const sent = await sendInTransaction(
      client,
      watch.conversationId,
      { id: newId(), content, source: 'pr_follow_up', startAs: 'change' },
      target,
    );
    await client.query('UPDATE runs SET route = $2 WHERE id = $1', [
      sent.run.id,
      JSON.stringify({ resumeKey: roundResumeKey(watch.id) }),
    ]);
    await record?.(client, sent.run.id);
    return sent.run.id;
  });
}

export const FOLLOW_UP_ROLE = 'PR follow-up rounds';

export async function sendRoundMessage(
  db: Db,
  watch: Watch,
  content: string,
  record?: RecordStart,
): Promise<string> {
  const target = await gatedChatTarget(
    { db, workspaceId: watch.workspaceId },
    watch.conversationId,
    FOLLOW_UP_ROLE,
  );
  const level = target.level === 'full-auto' ? 'hands-off' : (target.level ?? null);
  return startRoundWith(db, watch, content, { ...target, level }, record);
}

export async function startRoundRun(
  deps: FollowUpDeps,
  watch: Watch,
  content: string,
  record: RecordStart,
) {
  const start = deps.startRound;
  if (!start) return sendRoundMessage(deps.db, watch, content, record);
  return withTransaction(deps.db, async (client) => {
    await requireCurrentGoal(client, watch);
    const runId = await start(watch, content, client);
    await record(client, runId);
    return runId;
  });
}
