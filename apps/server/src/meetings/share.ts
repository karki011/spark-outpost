import { redactText, type Meeting, type SharedPageLink } from '@spark-outpost/contracts';
import { insertFinishedRunEntriesIn } from '../persistence/audit-log.ts';
import type { DbClient, Queryable } from '../persistence/db.ts';
import {
  createSubjectShare,
  ShareRefusedError,
  stopSubjectShare,
  type Created,
  type ShareAuditMethod,
  type ShareChoice,
  type ShareSubject,
  type StopDeps,
  type UploadDeps,
} from '../artifacts/share-engine.ts';
import { meetingShareKey } from '../artifacts/share-store.ts';
import { meetingPage, MeetingPageTooLarge, meetingShareText } from './share-page.ts';
import { getNotes } from './store.ts';

const RECORDING = 'Stop recording first, then share the meeting.';
const WRITING = 'Notes are still being written. Share the meeting when they’re done.';
const TOO_LARGE = 'These notes are too long to share as one page.';
const NO_NOTES = 'This meeting has no notes yet. Write notes, then share it.';
const HOLDS_SECRET =
  'These notes hold something that looks like a password, key or token, so they were not shared.';

const AUDIT_METHODS = {
  share: 'spark/meeting_share',
  unshare: 'spark/meeting_unshare',
} as const;

async function auditShare(
  client: DbClient,
  meeting: Meeting,
  method: ShareAuditMethod,
  share: SharedPageLink,
): Promise<void> {
  const { rows } = await client.query<{ run_id: string }>(
    `SELECT n.run_id FROM meeting_note_runs n JOIN runs r ON r.id = n.run_id
     WHERE n.meeting_id = $1 ORDER BY r.created_at DESC LIMIT 1`,
    [meeting.id],
  );
  const runId = rows[0]?.run_id;
  if (!runId) return;
  const payload = {
    meetingId: meeting.id,
    shareId: share.shareId,
    expiresAt: share.expiresAt,
    hasPasscode: share.hasPasscode,
  };
  await insertFinishedRunEntriesIn(client, runId, [
    {
      at: new Date(),
      direction: 'harness',
      kind: 'notification',
      method: AUDIT_METHODS[method],
      rpcId: null,
      sizeBytes: Buffer.byteLength(JSON.stringify(payload)),
      truncated: false,
      payload,
    },
  ]);
}

function meetingSubject(db: Queryable, meeting: Meeting): ShareSubject<SharedPageLink> {
  return {
    key: meetingShareKey(meeting.id),
    noun: 'meeting',
    present: (share) => share,
    page: async () => {
      if (meeting.state === 'recording') throw new ShareRefusedError(RECORDING);
      if (meeting.notesState === 'writing') throw new ShareRefusedError(WRITING);
      const notes = (await getNotes(db, meeting.id))?.markdown ?? '';
      if (!notes.trim()) throw new ShareRefusedError(NO_NOTES);
      const snapshot = { meeting, notes };
      const text = meetingShareText(snapshot);
      if (redactText(text) !== text) throw new ShareRefusedError(HOLDS_SECRET);
      try {
        return { title: meeting.title, html: meetingPage(snapshot) };
      } catch (error) {
        if (error instanceof MeetingPageTooLarge) throw new ShareRefusedError(TOO_LARGE);
        throw error;
      }
    },
    holdIfPresent: async (client) => {
      const { rowCount } = await client.query('SELECT 1 FROM meetings WHERE id = $1 FOR SHARE', [
        meeting.id,
      ]);
      return rowCount === 1;
    },
    audit: (client, method, share) => auditShare(client, meeting, method, share),
  };
}

export function shareMeeting(
  deps: UploadDeps,
  meeting: Meeting,
  choice: ShareChoice,
): Promise<Created<SharedPageLink>> {
  return createSubjectShare(deps, meetingSubject(deps.db, meeting), choice);
}

export function stopSharingMeeting(deps: StopDeps, meeting: Meeting): Promise<boolean> {
  return stopSubjectShare(deps, meetingSubject(deps.db, meeting));
}
