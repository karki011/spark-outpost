import { ABOUT_ME_ACTIVITY, aboutMeNoteSchema, type AboutMeNote } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';

export async function listAboutMeNotes(
  db: Queryable,
  conversationId: string,
): Promise<AboutMeNote[]> {
  const { rows } = await db.query<{ run_id: string; content: unknown }>(
    `SELECT e.run_id, e.payload->'content' AS content
     FROM run_events e
     JOIN runs r ON r.id = e.run_id
     WHERE r.conversation_id = $1
       AND e.type = 'ACTIVITY_SNAPSHOT' AND e.payload->>'activityType' = $2
     ORDER BY e.created_at, e.seq`,
    [conversationId, ABOUT_ME_ACTIVITY],
  );
  return rows.flatMap((row) => {
    const note = aboutMeNoteSchema.safeParse({ runId: row.run_id, note: row.content });
    return note.success ? [note.data] : [];
  });
}
