import type { Queryable } from './db.ts';

export async function requestedMode(db: Queryable, runId: string): Promise<string | null> {
  const { rows } = await db.query<{ requested_mode: string | null }>(
    'SELECT requested_mode FROM runs WHERE id = $1',
    [runId],
  );
  return rows[0]?.requested_mode ?? null;
}

export async function requestModeChange(
  db: Queryable,
  conversationId: string,
  provider: string,
  mode: string,
): Promise<void> {
  await db.query(
    `UPDATE runs SET
       agent_mode = CASE WHEN status = 'queued' THEN $3 ELSE agent_mode END,
       requested_mode = CASE WHEN status = 'queued' THEN requested_mode ELSE $3 END
     WHERE conversation_id = $1 AND provider = $2 AND mode = 'do'
       AND status IN ('queued', 'running', 'awaiting_approval')
       AND role IS NULL`,
    [conversationId, provider, mode],
  );
}
