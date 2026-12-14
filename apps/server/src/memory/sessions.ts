import type { Queryable } from '../persistence/db.ts';
import { SESSION_CLOSE_REASONS } from '../persistence/provider-sessions.ts';

const EVER_REMEMBERED = `(
  EXISTS (SELECT 1 FROM teammate_memory_lines l WHERE l.teammate_id = $2)
  OR EXISTS (
    SELECT 1 FROM memory_operations o WHERE o.teammate_id = $2 AND o.outcome = 'added'
  )
)`;

export async function closeSessionLedBy(
  db: Queryable,
  conversationId: string,
  sparkId: string | null,
): Promise<void> {
  if (!sparkId) return;
  await db.query(
    `UPDATE provider_sessions s SET closed_at = now(), close_reason = $3
     WHERE s.conversation_id = $1 AND s.closed_at IS NULL AND ${EVER_REMEMBERED}`,
    [conversationId, sparkId, SESSION_CLOSE_REASONS.sparkChanged],
  );
}

export async function closeSessionsOfSpark(
  db: Queryable,
  workspaceId: string,
  sparkId: string,
): Promise<void> {
  await db.query(
    `UPDATE provider_sessions s SET closed_at = now(), close_reason = $3
     FROM conversations c
     WHERE c.id = s.conversation_id AND c.workspace_id = $1 AND s.closed_at IS NULL
       AND (c.teammate_id = $2 OR EXISTS (
         SELECT 1 FROM projects p
         WHERE p.camp_conversation_id = c.id AND p.camp_leader_teammate_id = $2))
       AND ${EVER_REMEMBERED}`,
    [workspaceId, sparkId, SESSION_CLOSE_REASONS.sparkChanged],
  );
}
