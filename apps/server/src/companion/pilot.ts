import {
  isGatedProvider,
  pastedSecretKinds,
  type PilotRequest,
  type PilotResponse,
} from '@spark-outpost/contracts';
import { resolveRunTarget, type RunTargetDeps } from '../api/run-target.ts';
import { sendInTransaction } from '../persistence/conversations.ts';
import { withTransaction } from '../persistence/db.ts';
import { activeTurn, lockChat } from '../persistence/queue-flow.ts';
import { deviceOfRequest } from '../remote/run-mark.ts';
import {
  ASK_SPARK_NEEDS_GATED,
  AssistantUnavailableError,
  ensureAssistantChat,
} from './assistant.ts';

export async function startPilot(
  deps: RunTargetDeps & { pilotMac?: boolean },
  request: PilotRequest,
): Promise<PilotResponse> {
  if (!deps.pilotMac || deviceOfRequest())
    throw new AssistantUnavailableError('Start Pilot on the Mac running Spark.');
  if (pastedSecretKinds(request.content).length)
    throw new AssistantUnavailableError('Try again without any secrets.');
  const conversationId = await ensureAssistantChat(deps.db, deps.workspaceId);
  const target = await resolveRunTarget(deps, conversationId);
  if (!isGatedProvider(target.provider)) throw new AssistantUnavailableError(ASK_SPARK_NEEDS_GATED);
  return withTransaction(deps.db, async (client) => {
    const profile = await client.query(
      'SELECT 1 FROM profiles WHERE workspace_id = $1 AND assistant_conversation_id = $2 AND mac_control FOR UPDATE',
      [deps.workspaceId, conversationId],
    );
    if (!profile.rowCount)
      throw new AssistantUnavailableError('Turn on Mac control in Settings to use Pilot.');
    const chat = await lockChat(client, conversationId);
    if (!chat || chat.archived || chat.terminal || (await activeTurn(client, conversationId)))
      throw new AssistantUnavailableError(
        'Wait for Spark to finish or stop it before starting Pilot.',
      );
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [request.id]);
    const used = await client.query(
      `SELECT 1 FROM messages WHERE id = $1
       UNION ALL SELECT 1 FROM member_messages WHERE id = $1
       UNION ALL SELECT 1 FROM chat_queue WHERE id = $1 OR conversation_id = $2
       UNION ALL SELECT 1 FROM remote_messages WHERE message_id = $1`,
      [request.id, conversationId],
    );
    if (used.rowCount) throw new AssistantUnavailableError('Start Pilot with a fresh request.');
    const { run } = await sendInTransaction(
      client,
      conversationId,
      {
        id: request.id,
        content: request.content,
        source: 'voice',
      },
      target,
      undefined,
      true,
    );
    if (run.mode !== 'chat')
      throw new AssistantUnavailableError('Pilot requires an unlinked Ask Spark conversation.');
    if (!run.pilot) throw new AssistantUnavailableError('Start Pilot with a fresh request.');
    return { conversationId, runId: run.id };
  });
}
