import { TURN_WATCH_ACTIVITY, turnWatchSchema, type QuietTurn } from '@spark-outpost/contracts';
import { LISTED_CHAT } from './conversation-search.ts';
import type { Queryable } from './db.ts';

interface QuietTurnRow {
  run_id: string;
  conversation_id: string;
  title: string;
  content: unknown;
}

export async function listQuietTurns(db: Queryable, workspaceId: string): Promise<QuietTurn[]> {
  const { rows } = await db.query<QuietTurnRow>(
    `SELECT r.id AS run_id, c.id AS conversation_id, c.title, watch.content
     FROM runs r
     JOIN conversations c ON c.id = r.conversation_id
     JOIN LATERAL (
       SELECT e.payload->'content' AS content FROM run_events e
       WHERE e.run_id = r.id AND e.type = 'ACTIVITY_SNAPSHOT'
         AND e.payload->>'activityType' = $2
       ORDER BY e.seq DESC LIMIT 1
     ) watch ON true
     WHERE ${LISTED_CHAT} AND c.archived_at IS NULL AND r.status = 'running'
       AND watch.content->>'quiet' = 'true'
     ORDER BY r.created_at, r.id`,
    [workspaceId, TURN_WATCH_ACTIVITY],
  );
  return rows.flatMap((row) => {
    const watch = turnWatchSchema.safeParse(row.content);
    if (!watch.success) return [];
    return [
      { ...watch.data, runId: row.run_id, conversationId: row.conversation_id, title: row.title },
    ];
  });
}
