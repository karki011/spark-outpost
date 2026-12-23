import type { Run, StoredRunEvent } from '@spark-outpost/contracts';
import type { Queryable } from './db.ts';
import {
  RUN_AGENT_NAME_COLUMN,
  RUN_FROM_CHAT_COLUMN,
  RUN_QUIET_TICK_COLUMN,
  toRun,
  type RunRow,
} from './rows.ts';

const FINISHED_STATUSES = ['succeeded', 'failed', 'cancelled', 'outcome_unknown'];

export async function getRun(db: Queryable, id: string): Promise<Run | null> {
  const { rows } = await db.query<RunRow>(
    `SELECT r.*, ${RUN_AGENT_NAME_COLUMN}, ${RUN_FROM_CHAT_COLUMN}, ${RUN_QUIET_TICK_COLUMN} FROM runs r WHERE r.id = $1`,
    [id],
  );
  return rows[0] ? toRun(rows[0]) : null;
}

export async function latestTopRunId(
  db: Queryable,
  conversationId: string,
): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM runs WHERE conversation_id = $1 AND parent_run_id IS NULL
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [conversationId],
  );
  return rows[0]?.id ?? null;
}

export async function countActiveRuns(db: Queryable): Promise<number> {
  const { rows } = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM runs
     WHERE status IN ('queued', 'running', 'awaiting_approval')`,
  );
  return rows[0]?.count ?? 0;
}

export async function lockTopRun(db: Queryable, id: string): Promise<void> {
  await db.query(
    `WITH RECURSIVE up AS (
       SELECT id, parent_run_id FROM runs WHERE id = $1
       UNION ALL
       SELECT parent.id, parent.parent_run_id FROM runs parent JOIN up ON parent.id = up.parent_run_id
     )
     SELECT 1 FROM runs
     WHERE id = (SELECT id FROM up WHERE parent_run_id IS NULL) FOR UPDATE`,
    [id],
  );
}

export async function requestCancel(db: Queryable, id: string): Promise<Run | null> {
  await db.query(
    `WITH RECURSIVE tree AS (
       SELECT id FROM runs WHERE id = $1
       UNION ALL
       SELECT child.id FROM runs child JOIN tree ON child.parent_run_id = tree.id
     )
     UPDATE runs SET cancel_requested_at = COALESCE(cancel_requested_at, now())
     WHERE id IN (SELECT id FROM tree) AND status <> ALL($2::text[])`,
    [id, FINISHED_STATUSES],
  );
  return getRun(db, id);
}

export const RUN_EVENTS_PAGE = 1000;

export async function listRunEventsAfter(
  db: Queryable,
  runId: string,
  afterSeq: number,
): Promise<StoredRunEvent[]> {
  const { rows } = await db.query<{ seq: number; payload: StoredRunEvent['event'] }>(
    `SELECT seq, payload FROM run_events WHERE run_id = $1 AND seq > $2 ORDER BY seq LIMIT ${RUN_EVENTS_PAGE}`,
    [runId, afterSeq],
  );
  return rows.map((row) => ({ seq: row.seq, event: row.payload }));
}
