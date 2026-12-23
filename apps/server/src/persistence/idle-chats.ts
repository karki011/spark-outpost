import { chatTurn } from './chat-turns.ts';
import type { Queryable } from './db.ts';

export interface NearExpiry {
  conversationId: string;
  runId: string;
  provider: string;
}

export interface MinutesIdle {
  fromMinutes: number;
  toMinutes: number;
}

export async function chatsNearExpiry(
  db: Queryable,
  now: Date,
  idle: MinutesIdle,
): Promise<NearExpiry[]> {
  const { rows } = await db.query<{ conversation_id: string; run_id: string; provider: string }>(
    `SELECT r.conversation_id, r.id AS run_id, r.provider
     FROM run_prompt_cache cache
     JOIN runs r ON r.id = cache.run_id
     JOIN conversations c ON c.id = r.conversation_id
     JOIN profiles p ON p.workspace_id = c.workspace_id
     WHERE cache.ttl_seconds = 3600
       AND cache.last_at > $1::timestamptz - make_interval(mins => $3)
       AND cache.last_at <= $1::timestamptz - make_interval(mins => $2)
       AND p.compact_idle_conversations AND p.auto_compact AND p.spark_paused_at IS NULL
       AND p.assistant_conversation_id IS DISTINCT FROM c.id
       AND ${chatTurn('r')} AND r.status = 'succeeded' AND r.provider = 'claude'
       AND c.archived_at IS NULL AND c.session_type IS DISTINCT FROM 'terminal'
       AND NOT EXISTS (SELECT 1 FROM threads s WHERE s.conversation_id = c.id
         AND s.settled_at IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM runs later WHERE later.conversation_id = c.id
         AND ${chatTurn('later')}
         AND later.created_at > r.created_at)
       AND NOT EXISTS (SELECT 1 FROM runs busy WHERE busy.conversation_id = c.id
         AND busy.status IN ('queued', 'running', 'awaiting_approval'))
       AND NOT EXISTS (SELECT 1 FROM compactions k WHERE k.conversation_id = c.id
         AND k.created_at >= r.finished_at)`,
    [now, idle.fromMinutes, idle.toMinutes],
  );
  return rows.map((row) => ({
    conversationId: row.conversation_id,
    runId: row.run_id,
    provider: row.provider,
  }));
}
