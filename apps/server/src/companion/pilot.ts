import {
  isGatedProvider,
  refersToApp,
  refersToFirstApp,
  pilotCandidate,
  conversationalApp,
  pastedSecretKinds,
  type PilotRequest,
  type PilotResponse,
} from '@spark-outpost/contracts';
import type { IntakeDeps } from '../advisor/jev-types.ts';
import { pilotContinuity } from './pilot-continuity.ts';
import { pilotSession } from './pilot-session.ts';
import { routePilot } from './pilot-routing.ts';
import { resolveRunTarget, type RunTargetDeps } from '../api/run-target.ts';
import { sendInTransaction } from '../persistence/conversations.ts';
import { withTransaction, type Queryable } from '../persistence/db.ts';
import { activeTurn, lockChat } from '../persistence/queue-flow.ts';
import { deviceOfRequest } from '../remote/run-mark.ts';
import {
  ASK_SPARK_NEEDS_GATED,
  AssistantUnavailableError,
  ensureAssistantChat,
} from './assistant.ts';

export async function startPilot(
  deps: RunTargetDeps & { pilotMac?: boolean; jev?: IntakeDeps },
  request: PilotRequest,
  signal: AbortSignal = new AbortController().signal,
): Promise<PilotResponse> {
  if (!deps.pilotMac || deviceOfRequest())
    throw new AssistantUnavailableError('Start Pilot on the Mac running Spark.');
  if (pastedSecretKinds(request.content).length)
    throw new AssistantUnavailableError('Try again without any secrets.');
  if (request.followUp && request.jevRouting)
    throw new AssistantUnavailableError('Start Pilot again without Jev for this request.');
  const conversationId = await ensureAssistantChat(deps.db, deps.workspaceId);
  const target = await resolveRunTarget(deps, conversationId);
  if (!isGatedProvider(target.provider)) throw new AssistantUnavailableError(ASK_SPARK_NEEDS_GATED);
  const advisor =
    request.jevRouting && deps.jev ? { ...deps.jev, workspaceId: deps.workspaceId } : null;
  if (advisor) await checkStart(deps.db, deps.workspaceId, conversationId, request, false);
  const routingStart = performance.now();
  const suggested = await routePilot(advisor, request.content, signal);
  const named = pilotCandidate(request.content);
  const route =
    suggested.intent === 'other' && named?.intent === 'open_app'
      ? ({ intent: 'open_app', source: 'local', app: named.app } as const)
      : suggested;
  const candidate = named ?? conversationalApp(request.content);
  const routing: NonNullable<PilotResponse['routing']> = {
    decision:
      route.intent === 'other'
        ? request.jevRouting && candidate
          ? 'fallback'
          : 'assistant'
        : route.source,
    provider:
      route.intent === 'open_app' || (route.intent === 'read_app' && route.titles)
        ? null
        : target.provider,
    elapsedMs: Math.round(performance.now() - routingStart),
  };
  signal.throwIfAborted();
  return withTransaction(deps.db, async (client) => {
    await checkStart(client, deps.workspaceId, conversationId, request, true);
    signal.throwIfAborted();
    const ready = await pilotSession(client, conversationId, request, route, target.provider);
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
    let pilotReference;
    if (route.intent === 'other' && refersToApp(request.content)) {
      const { app } = await pilotContinuity(client, run.id, refersToFirstApp(request.content));
      pilotReference = app;
      if (!app) throw new AssistantUnavailableError('Please name the app to bring forward.');
      routing.decision = 'local';
      routing.provider = null;
    }
    await client.query(
      "UPDATE runs SET route = COALESCE(route, '{}'::jsonb) || $2::jsonb WHERE id = $1 AND voice_pilot",
      [run.id, JSON.stringify({ pilotRoute: route, pilotReference, ...ready })],
    );
    signal.throwIfAborted();
    return {
      conversationId,
      runId: run.id,
      routing,
      ...(ready && { readyUntil: ready.pilotReadyUntil }),
    };
  });
}

async function checkStart(
  client: Queryable,
  workspaceId: string,
  conversationId: string,
  request: PilotRequest,
  lock: boolean,
) {
  const profile = await client.query(
    `SELECT 1 FROM profiles WHERE workspace_id = $1 AND assistant_conversation_id = $2 AND mac_control ${lock ? 'FOR UPDATE' : ''}`,
    [workspaceId, conversationId],
  );
  if (!profile.rowCount)
    throw new AssistantUnavailableError('Turn on Mac control in Settings to use Pilot.');
  const chat = lock ? await lockChat(client, conversationId) : null;
  if (
    (lock && (!chat || chat.archived || chat.terminal)) ||
    (await activeTurn(client, conversationId))
  )
    throw new AssistantUnavailableError(
      'Wait for Spark to finish or stop it before starting Pilot.',
    );
  if (lock)
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [request.id]);
  const used = await client.query(
    `SELECT 1 FROM messages WHERE id = $1
       UNION ALL SELECT 1 FROM member_messages WHERE id = $1
       UNION ALL SELECT 1 FROM chat_queue WHERE id = $1 OR conversation_id = $2
       UNION ALL SELECT 1 FROM remote_messages WHERE message_id = $1`,
    [request.id, conversationId],
  );
  if (used.rowCount) throw new AssistantUnavailableError('Start Pilot with a fresh request.');
}
