import type { Queryable } from '../persistence/db.ts';
import { taskAskOfTurn } from '../persistence/task-asks.ts';
import { coordinatesOwnThreads, turnStart } from './asks.ts';

export interface ChatSession {
  conversationId: string | null;
  runId: string | null;
}

export interface ThreadNeeds {
  threads: boolean;
  thread_stop: boolean;
  thread_result: boolean;
}

const NEITHER: ThreadNeeds = { threads: false, thread_stop: false, thread_result: false };

const OWN_TURN = `FROM runs r JOIN conversations c ON c.id = r.conversation_id
  WHERE r.id = $2 AND c.id = $1 AND r.parent_run_id IS NULL
    AND r.source IS DISTINCT FROM 'voice' AND r.source IS DISTINCT FROM 'workflow'
    AND c.kind = 'chat'
    AND c.session_type <> 'terminal'`;

export async function chatMessagesNeed(db: Queryable, session: ChatSession): Promise<boolean> {
  if (session.conversationId === null || session.runId === null) return false;
  const { rowCount } = await db.query(`SELECT 1 ${OWN_TURN}`, [
    session.conversationId,
    session.runId,
  ]);
  return rowCount === 1;
}

export async function splitsIntoThreads(
  db: Queryable,
  conversationId: string,
): Promise<string[] | null> {
  const { rows } = await db.query<{ providers: string[] }>(
    `SELECT ARRAY(SELECT pc.provider FROM provider_connections pc
      WHERE pc.workspace_id=c.workspace_id AND pc.disconnected_at IS NULL
      AND pc.last_test_ok IS DISTINCT FROM false AND pc.provider IN ('claude','codex','zai','custom','acp')
      ORDER BY pc.provider) AS providers FROM conversations c
     WHERE c.id = $1 AND c.kind = 'chat' AND c.session_type <> 'terminal'
       AND EXISTS (SELECT 1 FROM conversation_projects cp WHERE cp.conversation_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM threads s WHERE s.conversation_id = c.id)`,
    [conversationId],
  );
  return rows[0]?.providers ?? null;
}

export async function threadNeeds(db: Queryable, session: ChatSession): Promise<ThreadNeeds> {
  if (session.conversationId === null || session.runId === null) return NEITHER;
  const { rows } = await db.query<{
    delegation: boolean;
    camp: boolean;
    thread: boolean;
    parent: boolean;
  }>(
    `SELECT
       COALESCE((SELECT chat_delegation FROM profiles WHERE workspace_id=c.workspace_id),true) AS delegation,
       EXISTS (SELECT 1 FROM conversation_projects cp WHERE cp.conversation_id = c.id) AS camp,
       EXISTS (SELECT 1 FROM threads s WHERE s.conversation_id = c.id) AS thread,
       EXISTS (SELECT 1 FROM threads s WHERE s.parent_conversation_id = c.id) AS parent
     ${OWN_TURN}`,
    [session.conversationId, session.runId],
  );
  const row = rows[0];
  if (!row) return NEITHER;
  const startedBy = await turnStart(db, session.runId);
  const ownTurnOrOwnThreads = startedBy === null || coordinatesOwnThreads(startedBy);
  const taskTurn =
    row.thread && (await taskAskOfTurn(db, session.conversationId, session.runId)) !== null;
  return {
    threads: row.delegation && row.camp && !row.thread && ownTurnOrOwnThreads,
    thread_stop: row.parent && ownTurnOrOwnThreads,
    thread_result: taskTurn,
  };
}
