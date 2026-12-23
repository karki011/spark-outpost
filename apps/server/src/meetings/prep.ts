import type { Router } from 'express';
import {
  meetingPrepKeySchema,
  meetingPrepSaveSchema,
  type MeetingAttachment,
  type MeetingPrep,
  type StartMeetingRequest,
} from '@spark-outpost/contracts';
import { BadRequestError, parseBody, parseQuery } from '../api/validation.ts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { createMeeting } from './store.ts';

async function lock(client: Queryable, workspaceId: string, eventKey: string) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))', [
    workspaceId,
    eventKey,
  ]);
}

async function prep(db: Queryable, workspaceId: string, eventKey: string): Promise<MeetingPrep> {
  const { rows } = await db.query<{ goal: string; user_notes: string; attachment_ids: string[] }>(
    'SELECT goal,user_notes,attachment_ids FROM meeting_prep WHERE workspace_id=$1 AND event_key=$2 AND expires_at>now()',
    [workspaceId, eventKey],
  );
  const row = rows[0];
  if (!row) return { goal: '', userNotes: '', attachments: [] };
  const files = await db.query<MeetingAttachment>(
    `
   SELECT id,name,media_type AS "mediaType",size FROM attachments
    WHERE workspace_id=$1 AND id=ANY($2::uuid[]) AND message_id IS NULL ORDER BY array_position($2::uuid[],id)`,
    [workspaceId, row.attachment_ids],
  );
  return { goal: row.goal, userNotes: row.user_notes, attachments: files.rows };
}

export function mountPrep(router: Router, db: Db, workspaceId: string) {
  router.get('/meeting-prep', async (req, res) => {
    const { eventKey } = parseQuery(meetingPrepKeySchema, req);
    res.set('Cache-Control', 'no-store').json(await prep(db, workspaceId, eventKey));
  });
  router.post('/meeting-prep', async (req, res) => {
    const { eventKey, goal, userNotes, attachmentIds, end } = parseBody(meetingPrepSaveSchema, req);
    const saved = await withTransaction(db, async (client) => {
      await lock(client, workspaceId, eventKey);
      const recording = await client.query(
        "SELECT 1 FROM meetings WHERE workspace_id=$1 AND event_key=$2 AND state='recording'",
        [workspaceId, eventKey],
      );
      if (recording.rowCount)
        throw new BadRequestError('Recording started. Edit context in the meeting.');
      if (!(goal.trim() || userNotes.trim() || attachmentIds.length)) {
        await clearPrep(client, workspaceId, eventKey);
      } else {
        const files = await client.query(
          'SELECT id FROM attachments WHERE workspace_id=$1 AND id=ANY($2::uuid[]) AND message_id IS NULL FOR UPDATE',
          [workspaceId, attachmentIds],
        );
        if (files.rowCount !== attachmentIds.length)
          throw new BadRequestError('Choose the files again.');
        await client.query(
          `INSERT INTO meeting_prep (workspace_id,event_key,goal,user_notes,attachment_ids,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6::timestamptz + interval '1 day')
      ON CONFLICT (workspace_id,event_key) DO UPDATE SET goal=excluded.goal,user_notes=excluded.user_notes,
      attachment_ids=excluded.attachment_ids,expires_at=excluded.expires_at`,
          [workspaceId, eventKey, goal, userNotes, attachmentIds, end],
        );
      }
      return prep(client, workspaceId, eventKey);
    });
    res.set('Cache-Control', 'no-store').json(saved);
  });
}

export async function clearPrep(db: Queryable, workspaceId: string, eventKey: string) {
  await db.query('DELETE FROM meeting_prep WHERE workspace_id=$1 AND event_key=$2', [
    workspaceId,
    eventKey,
  ]);
}

export async function createPreparedMeeting(
  db: Db,
  workspaceId: string,
  request: StartMeetingRequest,
) {
  const { eventKey } = request;
  if (!eventKey) return createMeeting(db, workspaceId, request);
  return withTransaction(db, async (client) => {
    await lock(client, workspaceId, eventKey);
    const data = await prep(client, workspaceId, eventKey);
    const meeting = await createMeeting(client, workspaceId, {
      ...request,
      goal: request.goal || data.goal,
    });
    if (data.userNotes)
      await client.query('UPDATE meetings SET user_notes=$2 WHERE id=$1', [
        meeting.id,
        data.userNotes,
      ]);
    if (data.attachments.length)
      await client.query(
        `INSERT INTO meeting_attachments (meeting_id,attachment_id,position)
   SELECT $1,attachment_id,ord-1 FROM unnest($2::uuid[]) WITH ORDINALITY AS f(attachment_id,ord)`,
        [meeting.id, data.attachments.map((file) => file.id)],
      );
    return { ...meeting, userNotes: data.userNotes };
  });
}
