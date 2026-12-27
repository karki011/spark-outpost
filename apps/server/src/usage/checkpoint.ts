import { HANDOFF_MINUTES, HANDOFF_PERCENT, type PlanWindow } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import type { Lease } from '../persistence/jobs.ts';
import { planUsage } from './plan-limits.ts';

export function checkpointReason(windows: PlanWindow[], now: number) {
  for (const w of windows) {
    if (Date.parse(w.resetsAt) <= now) continue;
    if (w.limited || w.usedPercent >= HANDOFF_PERCENT) return 'near';
    if (!w.estimatedLimitAt || now - Date.parse(w.observedAt) > 10 * 60000) continue;
    const at = Date.parse(w.estimatedLimitAt);
    if (at > now && at <= now + HANDOFF_MINUTES * 60000 && at < Date.parse(w.resetsAt))
      return 'pace';
  }
  return null;
}

export async function bookmark(db: Queryable, lease: Lease, reason: 'near' | 'pace' | 'exhausted') {
  await db.query(
    `INSERT INTO usage_checkpoints(run_id,reason,through_seq)
 SELECT r.id,$3,COALESCE((SELECT max(seq) FROM run_events WHERE run_id=r.id),0)
 FROM runs r JOIN jobs j ON j.run_id=r.id WHERE r.id=$1 AND j.lease_token=$2
 AND j.status='leased' AND j.lease_expires_at>now() AND r.parent_run_id IS NULL
 AND r.cancel_requested_at IS NULL AND r.source='ui' AND r.provider IN ('claude','codex')
 ON CONFLICT (run_id) DO UPDATE SET reason=excluded.reason,through_seq=excluded.through_seq,saved_at=now()
 WHERE usage_checkpoints.reason <> 'exhausted' AND (excluded.reason='exhausted' OR usage_checkpoints.through_seq<excluded.through_seq)`,
    [lease.runId, lease.token, reason],
  );
}

export async function prepareBookmark(
  db: Queryable,
  lease: Lease,
  workspaceId: string,
  provider: string,
) {
  if (provider !== 'claude') return;
  const now = new Date();
  const plans = await planUsage(db, workspaceId, now);
  const reason = checkpointReason(
    plans.flatMap((p) => p.windows),
    now.getTime(),
  );
  if (reason) await bookmark(db, lease, reason);
}
