import type { Queryable } from './db.ts';
import { newId } from './ids.ts';

export type ObservationSource =
  'secret_file' | 'secret_output' | 'private_data' | 'web_page' | 'mac_app' | 'calendar';

export interface Observation {
  source: ObservationSource;
  label: string;
}

export async function recordObservation(
  db: Queryable,
  runId: string,
  observation: Observation,
): Promise<void> {
  await db.query(
    `INSERT INTO run_observations (id, run_id, conversation_id, source, label)
     SELECT $1, r.id, r.conversation_id, $3, $4 FROM runs r WHERE r.id = $2
     ON CONFLICT (run_id, source, label) DO NOTHING`,
    [newId(), runId, observation.source, observation.label],
  );
}

export async function turnObservations(db: Queryable, runId: string): Promise<Observation[]> {
  const { rows } = await db.query<Observation>(
    `SELECT o.source, o.label FROM run_observations o
     JOIN runs seen ON seen.id = o.run_id
     JOIN runs current ON current.id = $1
     WHERE COALESCE(seen.parent_run_id, seen.id) = COALESCE(current.parent_run_id, current.id)
       AND left(o.label, $2) <> $3
     GROUP BY o.source, o.label ORDER BY min(o.created_at), o.label`,
    [runId, SPARK_TOOL_READ.length, SPARK_TOOL_READ],
  );
  return rows;
}

const OWN_CHAT_READS = [
  'spark_task',
  'spark_chat',
  'spark_chat_history',
  'spark_run',
  'spark_audit',
];

export const OWN_CHAT_LABELS: readonly string[] = OWN_CHAT_READS.map(
  (tool) => `private work data (${tool})`,
);

export const SPARK_TOOL_READ = 'Spark tool result (';

export function sparkToolRead(tool: string): Observation {
  return { source: 'private_data', label: `${SPARK_TOOL_READ}${tool})` };
}

export async function runConversation(
  db: Queryable,
  workspaceId: string,
  runId: string,
): Promise<string | null> {
  const { rows } = await db.query<{ conversation_id: string }>(
    `SELECT r.conversation_id FROM runs r JOIN conversations c ON c.id = r.conversation_id
     WHERE r.id = $1 AND c.workspace_id = $2`,
    [runId, workspaceId],
  );
  return rows[0]?.conversation_id ?? null;
}

export type ChatReads = 'outside' | 'unseen' | 'none';

export async function chatReads(db: Queryable, conversationId: string): Promise<ChatReads> {
  const { rows } = await db.query<{ outside: boolean; unseen: boolean }>(
    `SELECT
       EXISTS (SELECT 1 FROM run_observations
         WHERE conversation_id = $1 AND label <> ALL($2::text[])
           AND source IN ('web_page', 'private_data', 'mac_app', 'calendar'))
       OR EXISTS (SELECT 1 FROM chat_asks
         WHERE to_conversation_id = $1 AND delivered_as IS NOT NULL) AS outside,
       EXISTS (SELECT 1 FROM conversations
         WHERE id = $1 AND session_type = 'terminal') AS unseen`,
    [conversationId, OWN_CHAT_LABELS],
  );
  if (rows[0]?.outside) return 'outside';
  return rows[0]?.unseen ? 'unseen' : 'none';
}
