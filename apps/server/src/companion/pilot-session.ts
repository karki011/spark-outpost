import {
  VOICE_APPROVAL_NOTE,
  PILOT_READY_MS,
  pilotTaskApp,
  pilotReadApp,
  pilotBundleId,
  type PilotRequest,
} from '@spark-outpost/contracts';
import { chatTurn } from '../persistence/chat-turns.ts';
import { deviceOfRequest } from '../remote/run-mark.ts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { AssistantUnavailableError } from './assistant.ts';
import type { PilotRoute } from './pilot-routing.ts';

function ended(): never {
  throw new AssistantUnavailableError(
    'Pilot follow-ups ended. Review the request and start Pilot again.',
  );
}

export async function pilotSession(
  db: Queryable,
  conversationId: string,
  request: PilotRequest,
  route: PilotRoute,
  provider: string,
) {
  if (!request.followUp) return;
  const app = pilotTaskApp(request.content);
  if (
    !app ||
    route.intent === 'other' ||
    route.source !== 'local' ||
    route.app !== app ||
    (route.titles && route.titles.length !== 1)
  )
    throw new AssistantUnavailableError(
      request.followUp === 'ready'
        ? 'Choose a supported single-app request to keep Pilot ready.'
        : 'Pilot follow-ups ended. Review the request and start Pilot again.',
    );
  if (request.followUp === 'ready') {
    const stopped = await db.query(
      `SELECT 1 FROM pilot_early_ends e JOIN conversations c ON e.workspace_id=c.workspace_id
       WHERE c.id=$1 AND e.session_id=$2 AND e.expires_at>now()`,
      [conversationId, request.id],
    );
    if (stopped.rowCount) return;
    return { pilotReadyUntil: Date.now() + PILOT_READY_MS, pilotSessionId: request.id };
  }
  if (route.intent !== 'read_app' || pilotReadApp(request.content) !== app) return ended();
  const { rows } = await db.query<{ until_ms: unknown; session_id: string | null }>(
    `SELECT r.route->'pilotReadyUntil' AS until_ms, r.route->>'pilotSessionId' AS session_id
     FROM runs r
    WHERE r.id=$1 AND r.conversation_id=$2 AND r.provider=$3
      AND r.voice_pilot AND r.source='voice' AND r.remote_device_id IS NULL
      AND r.status='succeeded' AND r.cancel_requested_at IS NULL
      AND r.route->'pilotRoute'->>'app'=$4
      AND r.id=(SELECT id FROM runs WHERE conversation_id=$2 AND ${chatTurn()} ORDER BY created_at DESC,id DESC LIMIT 1)
      AND ((r.route->'pilotRoute'->>'intent'='open_app' AND r.pilot_steps=1 AND lower(r.route->>'pilotOpened')=lower($5))
        OR EXISTS (SELECT 1 FROM approvals a WHERE a.run_id=r.id AND a.kind='spark_action'
        AND a.payload->'sparkAction'->>'action'='mac_use_app'
        AND lower(a.payload->'sparkAction'->>'bundleId')=lower($5)))
      AND NOT EXISTS (SELECT 1 FROM approvals a WHERE a.run_id=r.id AND
        (a.status<>'allowed' OR a.decided_by IS DISTINCT FROM 'user' OR a.note=$6 OR a.answered_device_id IS NOT NULL))`,
    [request.followUp, conversationId, provider, app, pilotBundleId(app), VOICE_APPROVAL_NOTE],
  );
  const until = rows[0]?.until_ms;
  const now = Date.now();
  if (typeof until !== 'number' || until <= now || until > now + PILOT_READY_MS) return ended();
  const pilotSessionId = rows[0]?.session_id;
  if (!pilotSessionId) return ended();
  return { pilotReadyUntil: until, pilotSessionId };
}

export async function endPilotSession(db: Db, workspaceId: string, sessionId: string) {
  if (deviceOfRequest()) throw new AssistantUnavailableError('End Pilot on the Mac running Spark.');
  return withTransaction(db, async (client) => {
    await client.query('SELECT 1 FROM profiles WHERE workspace_id=$1 FOR UPDATE', [workspaceId]);
    await client.query('DELETE FROM pilot_early_ends WHERE workspace_id=$1 AND expires_at<=now()', [
      workspaceId,
    ]);
    const cleared = await client.query(
      `UPDATE runs r SET route=(r.route - 'pilotReadyUntil' - 'pilotSessionId') || '{"pilotEnded":true}'::jsonb
      FROM conversations c WHERE c.id=r.conversation_id AND c.workspace_id=$1
      AND r.voice_pilot AND r.route->>'pilotSessionId'=$2`,
      [workspaceId, sessionId],
    );
    if (!cleared.rowCount)
      await client.query(
        `INSERT INTO pilot_early_ends(workspace_id,session_id)
       SELECT $1::uuid,$2::uuid WHERE NOT EXISTS (SELECT 1 FROM messages WHERE id=$2)
       ON CONFLICT DO NOTHING`,
        [workspaceId, sessionId],
      );
    return { ok: true };
  });
}
