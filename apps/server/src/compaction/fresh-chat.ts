import { moveReportToTurn } from '../crew-flows/run-records.ts';
import { RENAMED_TITLE_MAX_LENGTH, clipAtWord } from '@spark-outpost/contracts';
import { resolveRunTarget } from '../api/run-target.ts';
import { carryCampConversation } from '../persistence/camp-conversations.ts';
import { insertCompaction } from '../persistence/compactions.ts';
import { sendInTransaction } from '../persistence/conversations.ts';
import { withTransaction, type Db, type DbClient } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import type { ContextReading } from '../persistence/provider-sessions.ts';
import { moveOpenThreads } from '../threads/open-threads.ts';
import type { RunInput } from '../workflow/run-input.ts';

export interface FreshChat {
  id: string;
  title: string;
}

export function continuedTitle(title: string): string {
  return clipAtWord(`${title} (continued)`, RENAMED_TITLE_MAX_LENGTH);
}

export async function startFreshChat(
  db: Db,
  input: Pick<RunInput, 'identity' | 'workspaceId' | 'userRequest' | 'workflowStarted'>,
  summary: string,
  reading: ContextReading | null,
): Promise<FreshChat> {
  const id = newId();
  const from = input.identity.threadId;
  const { title, compactionId } = await withTransaction(db, async (client) => {
    const linked = await linkFreshChat(
      client,
      id,
      from,
      input.workspaceId,
      input.identity.runId,
      summary,
      reading,
    );
    await carryCampConversation(client, from, id);
    await moveOpenThreads(client, from, id);
    return linked;
  });
  const target = await resolveRunTarget({ db, workspaceId: input.workspaceId }, id);
  const messageId = newId();
  const sent = await withTransaction(db, async (client) => {
    if (input.workflowStarted) await moveReportToTurn(client, input.identity.runId, messageId);
    return sendInTransaction(
      client,
      id,
      {
        id: messageId,
        content: input.userRequest,
        ...(input.workflowStarted ? { source: 'workflow' as const } : {}),
      },
      target,
    );
  });
  await db.query('UPDATE compactions SET run_id = $2 WHERE id = $1', [compactionId, sent.run.id]);
  return { id, title };
}

export async function linkFreshChat(
  client: DbClient,
  id: string,
  from: string,
  workspaceId: string,
  runId: string,
  summary: string,
  reading: ContextReading | null,
) {
  const { rows } = await client.query<{ title: string }>(
    'SELECT title FROM conversations WHERE id = $1 AND workspace_id = $2',
    [from, workspaceId],
  );
  const named = continuedTitle(rows[0]?.title ?? '');
  await client.query(
    `INSERT INTO conversations (id, workspace_id, title, title_source, provider, acp_agent_id, overrides)
       SELECT $1, workspace_id, $3, 'user', provider, acp_agent_id, overrides
       FROM conversations WHERE id = $2`,
    [id, from, named],
  );
  await client.query(
    `INSERT INTO conversation_projects (conversation_id, project_id, position)
       SELECT $1, project_id, position FROM conversation_projects WHERE conversation_id = $2`,
    [id, from],
  );

  const inserted = await insertCompaction(client, {
    conversationId: id,
    runId: null,
    sessionRowId: null,
    agentKey: null,
    method: 'spark',
    tokensBefore: reading?.used ?? null,
    tokensAfter: null,
    contextSize: reading?.size ?? null,
    summary,
    lastMessageId: null,
    fromConversationId: from,
    fromRunId: runId,
  });
  return { title: named, compactionId: inserted };
}
