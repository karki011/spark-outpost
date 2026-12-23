import { AGENT_DEFAULT_MODEL, PERMISSION_DO, savedModel } from '@spark-outpost/contracts';
import { runMode, type RunTarget } from './conversations.ts';
import { withTransaction, type Db } from './db.ts';
import { newId } from './ids.ts';
import { chatTurn } from './chat-turns.ts';
import { keepPausedByStop } from './queue-pause.ts';
import { isSettledThread } from './thread-settle.ts';

export const AGENT_CYCLE_SOURCE = 'agent_cycle';

const ACTIVE = `('queued', 'running', 'awaiting_approval')`;

export async function startAgentCycleRun(
  db: Db,
  conversationId: string,
  target: RunTarget,
): Promise<string | null> {
  return withTransaction(db, async (client) => {
    const chat = await client.query(
      `SELECT 1 FROM conversations
       WHERE id = $1 AND archived_at IS NULL AND session_type <> 'terminal' FOR UPDATE`,
      [conversationId],
    );
    if (!chat.rowCount || (await isSettledThread(client, conversationId))) return null;
    const active = await client.query(
      `SELECT 1 FROM runs WHERE conversation_id = $1 AND ${chatTurn()}
         AND status IN ${ACTIVE} LIMIT 1`,
      [conversationId],
    );
    if (active.rowCount) return null;
    await keepPausedByStop(client, conversationId);
    const runId = newId();
    const mode = await runMode(client, conversationId, target.permission ?? null);
    const { rowCount } = await client.query(
      `INSERT INTO runs (id, conversation_id, user_message_id, provider, model, effort, status,
         task_id, plan_version, mode, level, agent_mode, config_values, picked_mode, source,
         agent_default)
       SELECT $1, last.conversation_id, NULL, $3, $4, $5, 'queued', last.task_id,
         last.plan_version, $6, $7, $8, $9, $6, $10, $11
       FROM runs last
       WHERE last.conversation_id = $2 AND ${chatTurn('last')} AND last.provider = $3
       ORDER BY last.created_at DESC, last.id DESC LIMIT 1`,
      [
        runId,
        conversationId,
        target.provider,
        savedModel(target.model),
        target.effort ?? null,
        mode,
        mode === PERMISSION_DO ? (target.level ?? null) : null,
        target.agentMode ?? null,
        JSON.stringify(target.options ?? {}),
        AGENT_CYCLE_SOURCE,
        target.model === AGENT_DEFAULT_MODEL,
      ],
    );
    if (!rowCount) return null;
    await client.query(`INSERT INTO jobs (id, run_id, status) VALUES ($1, $2, 'queued')`, [
      newId(),
      runId,
    ]);
    await client.query('UPDATE conversations SET updated_at = now() WHERE id = $1', [
      conversationId,
    ]);
    await client.query(`SELECT pg_notify('jobs', $1)`, [runId]);
    return runId;
  });
}

export async function closedChats(db: Db, conversationIds: readonly string[]): Promise<string[]> {
  if (conversationIds.length === 0) return [];
  const { rows } = await db.query<{ id: string }>(
    `SELECT wanted.id FROM unnest($1::uuid[]) AS wanted(id)
     WHERE NOT EXISTS (
       SELECT 1 FROM conversations c WHERE c.id = wanted.id AND c.archived_at IS NULL
     ) OR EXISTS (
       SELECT 1 FROM threads s WHERE s.conversation_id = wanted.id AND s.settled_at IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM runs r WHERE r.conversation_id = s.conversation_id
             AND r.status IN ${ACTIVE}
         )
     )`,
    [conversationIds],
  );
  return rows.map((row) => row.id);
}
