import type { Queryable } from '../persistence/db.ts';
import { validatedPilotRoute } from './pilot-routing.ts';

interface Prior {
  id: string;
  voice_pilot: boolean;
  source: string;
  status: string;
  content: string;
  route: unknown;
  recent: boolean;
}

export async function pilotContinuity(db: Queryable, runId: string) {
  const { rows } = await db.query<Prior>(
    `SELECT r.id, r.voice_pilot, r.source, r.status, m.content, r.route->'pilotRoute' AS route,
       p.mac_control AND NOT (r.route ? 'pilotEnded') AND r.remote_device_id IS NULL AND r.cancel_requested_at IS NULL AND r.finished_at > now() - interval '30 minutes' AS recent
     FROM runs current_run
     JOIN runs r ON r.conversation_id=current_run.conversation_id
       AND r.parent_run_id IS NULL AND r.created_at < current_run.created_at
     JOIN profiles p ON p.assistant_conversation_id=current_run.conversation_id
     LEFT JOIN messages m ON m.id=r.user_message_id
     WHERE current_run.id=$1 AND current_run.voice_pilot
       AND (p.assistant_history_from IS NULL OR r.created_at >= p.assistant_history_from)
     ORDER BY r.created_at DESC, r.id DESC LIMIT 13`,
    [runId],
  );
  let previous: string | null = null;

  for (const row of rows) {
    if (
      !row.voice_pilot ||
      row.source !== 'voice' ||
      row.status !== 'succeeded' ||
      !row.content ||
      !row.recent
    )
      break;
    const route = validatedPilotRoute(row.content, row.route);
    if (!route) break;
    if (route.intent !== 'open_app' && !(route.intent === 'read_app' && route.titles)) {
      previous = row.id;
      break;
    }
  }
  return { previous };
}
