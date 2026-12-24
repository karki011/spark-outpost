import type { CostHandoff, CostHandoffChoice } from '@spark-outpost/contracts';
import { MOVABLE_CHAT } from '../persistence/camp-moves.ts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { ACTIVE_STATUSES } from '../persistence/queue-flow.ts';
import { loadRunInput } from '../workflow/run-input.ts';
import { linkFreshChat } from './fresh-chat.ts';
import { planDone } from './natural-break.ts';
import { buildChatSummary } from './summary.ts';

interface BreakRow {
  id: string;
  todo: unknown;
  pull: number | null;
  cost: number;
}

export async function costHandoff(
  db: Queryable,
  workspaceId: string,
  chat: string,
): Promise<CostHandoff | null> {
  const { rows } = await db.query<BreakRow>(
    `SELECT r.id, r.todo, spend.cost,
       (SELECT w.number FROM pr_watches w WHERE w.conversation_id = c.id
          AND w.pr_state = 'merged' AND w.merged_at >= r.created_at
        ORDER BY w.merged_at DESC, w.id DESC LIMIT 1) AS pull
     FROM conversations c JOIN profiles p ON p.workspace_id = c.workspace_id
     CROSS JOIN LATERAL (
       SELECT id, created_at, status, todo FROM runs
       WHERE conversation_id = c.id AND parent_run_id IS NULL
       ORDER BY created_at DESC, id DESC LIMIT 1
     ) r
     CROSS JOIN LATERAL (
       SELECT sum(cost_usd)::float8 AS cost FROM runs WHERE conversation_id = c.id
     ) spend
     WHERE c.id = $1 AND c.workspace_id = $2 AND c.archived_at IS NULL AND ${MOVABLE_CHAT}
       AND r.status = 'succeeded' AND spend.cost >= p.handoff_usd
       AND spend.cost >= COALESCE(c.handoff_snoozed_until_usd, 0)
       AND NOT EXISTS (SELECT 1 FROM runs WHERE conversation_id = c.id AND status IN ${ACTIVE_STATUSES})
       AND NOT EXISTS (SELECT 1 FROM chat_queue WHERE conversation_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM compactions WHERE from_conversation_id = c.id AND from_run_id = r.id)`,
    [chat, workspaceId],
  );
  const row = rows[0];
  if (!row || (row.pull === null && !planDone(row.todo))) return null;
  return { runId: row.id, pull: row.pull, costUsd: row.cost };
}

export async function chooseCostHandoff(
  db: Db,
  workspaceId: string,
  chat: string,
  choice: CostHandoffChoice,
) {
  const current = await costHandoff(db, workspaceId, chat);
  if (current?.runId !== choice.runId) return null;
  const summary =
    choice.action === 'start'
      ? await buildChatSummary(db, await loadRunInput(db, choice.runId, 'completed'), 'completed')
      : null;
  return withTransaction(db, async (client) => {
    await client.query(
      'SELECT id FROM conversations WHERE id = $1 AND workspace_id = $2 FOR UPDATE',
      [chat, workspaceId],
    );
    const offer = await costHandoff(client, workspaceId, chat);
    if (offer?.runId !== choice.runId) return null;
    if (summary === null) {
      await client.query('UPDATE conversations SET handoff_snoozed_until_usd = $2 WHERE id = $1', [
        chat,
        offer.costUsd * 2,
      ]);
      return { conversationId: null };
    }
    const conversationId = newId();
    await linkFreshChat(client, conversationId, chat, workspaceId, choice.runId, summary, null);
    return { conversationId };
  });
}
