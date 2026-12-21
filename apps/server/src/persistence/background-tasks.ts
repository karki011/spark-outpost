import {
  BACKGROUND_TASK,
  applyBackgroundTaskEvent,
  parseRunEvent,
  type BackgroundTask,
} from '@spark-outpost/contracts';
import type { Queryable } from './db.ts';

interface EventRow {
  run_id: string;
  payload: unknown;
}

const TASK_EVENTS = `(e.type = 'CUSTOM' AND e.payload->>'name' = '${BACKGROUND_TASK}')
  OR e.type IN ('RUN_FINISHED', 'RUN_ERROR')`;

export function backgroundTasksFromEvents(
  rows: readonly EventRow[],
): Record<string, BackgroundTask[]> {
  const byRun = new Map<string, readonly BackgroundTask[]>();
  for (const row of rows) {
    const event = parseRunEvent(row.payload);
    if (!event) continue;
    byRun.set(row.run_id, applyBackgroundTaskEvent(byRun.get(row.run_id) ?? [], event));
  }
  const shown: Record<string, BackgroundTask[]> = {};
  for (const [runId, tasks] of byRun) {
    if (tasks.length > 0) shown[runId] = [...tasks];
  }
  return shown;
}

export async function conversationBackgroundTasks(
  db: Queryable,
  conversationId: string,
): Promise<Record<string, BackgroundTask[]>> {
  const { rows } = await db.query<EventRow>(
    `SELECT e.run_id, e.payload FROM run_events e
     WHERE e.run_id IN (
         SELECT DISTINCT t.run_id FROM run_events t JOIN runs r ON r.id = t.run_id
         WHERE r.conversation_id = $1 AND t.type = 'CUSTOM'
           AND t.payload->>'name' = '${BACKGROUND_TASK}')
       AND (${TASK_EVENTS})
     ORDER BY e.run_id, e.seq`,
    [conversationId],
  );
  return backgroundTasksFromEvents(rows);
}

export async function runBackgroundTask(
  db: Queryable,
  runId: string,
  taskId: string,
): Promise<BackgroundTask | null> {
  const { rows } = await db.query<EventRow>(
    `SELECT e.run_id, e.payload FROM run_events e
     WHERE e.run_id = $1 AND (${TASK_EVENTS})
     ORDER BY e.seq`,
    [runId],
  );
  return backgroundTasksFromEvents(rows)[runId]?.find((task) => task.id === taskId) ?? null;
}

export async function keepTaskOutputFile(
  db: Queryable,
  runId: string,
  taskId: string,
  path: string,
): Promise<void> {
  await db.query(
    `INSERT INTO background_task_outputs (run_id, task_id, path) VALUES ($1, $2, $3)
     ON CONFLICT (run_id, task_id) DO UPDATE SET path = EXCLUDED.path`,
    [runId, taskId, path],
  );
}

export async function taskOutputFile(
  db: Queryable,
  runId: string,
  taskId: string,
): Promise<string | null> {
  const { rows } = await db.query<{ path: string }>(
    'SELECT path FROM background_task_outputs WHERE run_id = $1 AND task_id = $2',
    [runId, taskId],
  );
  return rows[0]?.path ?? null;
}

export async function requestTaskStop(
  db: Queryable,
  runId: string,
  taskId: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE runs SET stop_task_ids = array_append(stop_task_ids, $2)
     WHERE id = $1 AND status IN ('running', 'awaiting_approval')
       AND cancel_requested_at IS NULL AND NOT ($2 = ANY (stop_task_ids))`,
    [runId, taskId],
  );
  return rowCount === 1;
}

export async function clearTaskStop(db: Queryable, runId: string, taskId: string): Promise<void> {
  await db.query('UPDATE runs SET stop_task_ids = array_remove(stop_task_ids, $2) WHERE id = $1', [
    runId,
    taskId,
  ]);
}

export async function requestedTaskActions(
  db: Queryable,
  runId: string,
): Promise<{ stops: string[]; messages: string[] }> {
  const { rows } = await db.query<{ stops: string[]; messages: string[] }>(
    `SELECT stop_task_ids AS stops, ARRAY(SELECT id FROM worker_messages WHERE run_id=$1 AND claimed_at IS NULL AND created_at > now() - interval '10 seconds') AS messages FROM runs WHERE id = $1`,
    [runId],
  );
  return rows[0] ?? { stops: [], messages: [] };
}
