import type { Db } from '../persistence/db.ts';
import { POLL_CHANNEL } from '../pr-tracking/refresh.ts';
import type { InboxPull } from './group.ts';

type Pull = InboxPull & { host: string };
const address = (pull: Pull) => `${pull.host}/${pull.repo}#${pull.number}`.toLowerCase();
function fingerprint(pull: Pull) {
  return JSON.stringify([
    pull.headSha,
    pull.draft,
    pull.checks,
    pull.failingChecks,
    pull.conflict,
    pull.behind,
    pull.openThreads,
    pull.changesRequested,
    pull.approvedBy.toSorted(),
    pull.waitingOn.toSorted(),
    pull.scores,
    pull.comments,
    pull.updatedAt,
  ]);
}

export async function wakeChangedWatches(
  db: Db,
  workspaceId: string,
  previous: Pull[],
  fresh: Pull[],
) {
  const before = new Map(previous.map((p) => [address(p), fingerprint(p)]));
  const changed = fresh
    .filter((p) => before.has(address(p)) && before.get(address(p)) !== fingerprint(p))
    .map(address);
  await wakeWatches(db, workspaceId, changed);
}

export async function wakeWatches(db: Db, workspaceId: string, changed: string[]) {
  if (!changed.length) return;
  await db
    .query(
      `WITH due AS (
 UPDATE pr_watches w SET next_poll_at=now()
 WHERE workspace_id=$1 AND follow_up AND phase IN ('watching','needs_you')
 AND lower(host || '/' || owner || '/' || repo || '#' || number)=ANY($2::text[])
 AND next_poll_at > now() AND (rate_limit_until IS NULL OR rate_limit_until <= now())
 AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.workspace_id=w.workspace_id AND p.spark_paused_at IS NOT NULL)
 AND EXISTS (SELECT 1 FROM conversations c WHERE c.id=w.conversation_id AND c.archived_at IS NULL)
 RETURNING id
 ) SELECT pg_notify($3,'') WHERE EXISTS(SELECT 1 FROM due)`,
      [workspaceId, changed, POLL_CHANNEL],
    )
    .catch(() => console.warn('Could not wake PR watches. Regular polling will retry.'));
}
