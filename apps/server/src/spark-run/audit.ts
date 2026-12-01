import type { WorkEventKind } from '@spark-outpost/contracts';
import { insertFinishedRunEntries } from '../persistence/audit-log.ts';
import type { Db } from '../persistence/db.ts';

type ChatChange =
  | { action: 'tags_replaced'; keys: string[] }
  | { action: 'work_item'; event: WorkEventKind | 'removed'; workItemId: string };

async function latestFinishedRun(db: Db, conversationId: string): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM runs
     WHERE conversation_id = $1 AND parent_run_id IS NULL
       AND status NOT IN ('queued', 'running', 'awaiting_approval')
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [conversationId],
  );
  return rows[0]?.id ?? null;
}

export async function auditChatChange(
  db: Db,
  conversationId: string,
  change: ChatChange,
): Promise<void> {
  const runId = await latestFinishedRun(db, conversationId);
  if (runId === null) return;
  const payload = { ...change, by: 'user' };
  await insertFinishedRunEntries(db, runId, [
    {
      at: new Date(),
      direction: 'harness',
      kind: 'notification',
      method: 'spark/spark_run',
      rpcId: null,
      sizeBytes: Buffer.byteLength(JSON.stringify(payload)),
      truncated: false,
      payload,
    },
  ]).catch(() => undefined);
}
