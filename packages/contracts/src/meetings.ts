import { z } from 'zod';
import { gatedProviderIdSchema, providerIdSchema } from './provider-ids.ts';

export const MEETING_TITLE_MAX = 200;
export const MEETING_GOAL_MAX = 500;
export const MEETING_USER_NOTES_MAX = 16_000;
export const MEETING_NOTES_MAX = 64_000;
export const MEETING_LINE_MAX = 4_000;
export const MEETING_LINES_PAGE = 200;
export const MEETING_LINES_APPEND_MAX = 100;
export const MEETING_LIST_PAGE = 50;
export const MEETING_SNIPPETS = 3;
export const MEETING_ATTACHMENTS_MAX = 10;
export const MEETING_UNTITLED = 'Untitled meeting';

export const meetingSourceSchema = z.enum(['calendar', 'adhoc']);
export type MeetingSource = z.infer<typeof meetingSourceSchema>;

export const meetingStateSchema = z.enum(['recording', 'ended', 'interrupted']);
export type MeetingState = z.infer<typeof meetingStateSchema>;

export const meetingNotesStateSchema = z.enum(['none', 'writing', 'ready', 'failed']);
export type MeetingNotesState = z.infer<typeof meetingNotesStateSchema>;

export const meetingSpeakerSchema = z.enum(['you', 'others']);
export type MeetingSpeaker = z.infer<typeof meetingSpeakerSchema>;

export const MEETING_SPEAKER_LABELS: Record<MeetingSpeaker, string> = {
  you: 'You',
  others: 'Others',
};

export const meetingSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  source: meetingSourceSchema,
  eventKey: z.string().nullable(),
  calendarName: z.string().nullable(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  state: meetingStateSchema,
  goal: z.string(),
  userNotes: z.string(),
  lineCount: z.number().int().min(0),
  notesState: meetingNotesStateSchema,
  notesNote: z.string().nullable(),
});
export type Meeting = z.infer<typeof meetingSchema>;

export const meetingLineSchema = z.object({
  seq: z.number().int().min(1),
  speaker: meetingSpeakerSchema,
  text: z.string(),
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(0),
});
export type MeetingLine = z.infer<typeof meetingLineSchema>;

export const newMeetingLineSchema = z.object({
  speaker: meetingSpeakerSchema,
  text: z.string().trim().min(1).max(MEETING_LINE_MAX),
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(0),
});
export type NewMeetingLine = z.infer<typeof newMeetingLineSchema>;

export const MEETING_LIVE_WORDS_STALE_MS = 3_000;

export const meetingLiveWordsSchema = z.object({
  speaker: meetingSpeakerSchema,
  text: z.string().max(MEETING_LINE_MAX),
  startMs: z.number().int().min(0),
});
export type MeetingLiveWords = z.infer<typeof meetingLiveWordsSchema>;

export const meetingNotesSchema = z.object({
  markdown: z.string(),
  writtenAt: z.iso.datetime(),
  editedAt: z.iso.datetime().nullable(),
  runId: z.uuid().nullable(),
});
export type MeetingNotes = z.infer<typeof meetingNotesSchema>;

export const meetingAttachmentSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  mediaType: z.string(),
  size: z.number().int().min(0),
});
export type MeetingAttachment = z.infer<typeof meetingAttachmentSchema>;

export const meetingDetailSchema = z.object({
  meeting: meetingSchema,
  notes: meetingNotesSchema.nullable(),
  attachments: z.array(meetingAttachmentSchema),
});
export type MeetingDetail = z.infer<typeof meetingDetailSchema>;

export const meetingJoinNotesSchema = z.object({
  detail: meetingDetailSchema.nullable(),
  problem: z.string().max(500).nullable(),
});
export type MeetingJoinNotes = z.infer<typeof meetingJoinNotesSchema>;

export const meetingStatusSchema = z.object({
  supported: z.boolean(),
  available: z.boolean(),
  reason: z.string().nullable(),
  recordingId: z.uuid().nullable(),
  recordingEventKey: z.string().optional(),
  screenRequested: z.boolean().optional(),
});
export type MeetingStatus = z.infer<typeof meetingStatusSchema>;

export const meetingModelSettingsSchema = z.object({
  provider: gatedProviderIdSchema.nullable(),
  model: z.string().min(1).max(200).nullable(),
  effort: z.string().min(1).max(40).nullable(),
});
export type MeetingModelSettings = z.infer<typeof meetingModelSettingsSchema>;

export const meetingModelRunsOnSchema = z.object({
  provider: providerIdSchema,
  model: z.string().nullable(),
  modelLabel: z.string().nullable(),
  effort: z.string().nullable(),
});
export type MeetingModelRunsOn = z.infer<typeof meetingModelRunsOnSchema>;

export const meetingModelViewSchema = z.object({
  settings: meetingModelSettingsSchema,
  runsOn: meetingModelRunsOnSchema.nullable(),
  questionsOn: meetingModelRunsOnSchema.nullable(),
});
export type MeetingModelView = z.infer<typeof meetingModelViewSchema>;

export const startMeetingRequestSchema = z.object({
  title: z.string().trim().max(MEETING_TITLE_MAX).optional(),
  eventKey: z.string().min(1).max(600).optional(),
  calendarName: z.string().trim().max(200).optional(),
  goal: z.string().trim().max(MEETING_GOAL_MAX).optional(),
});
export type StartMeetingRequest = z.infer<typeof startMeetingRequestSchema>;

export const meetingPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(MEETING_TITLE_MAX),
    goal: z.string().trim().max(MEETING_GOAL_MAX),
    userNotes: z.string().max(MEETING_USER_NOTES_MAX),
  })
  .partial();
export type MeetingPatch = z.infer<typeof meetingPatchSchema>;

export const meetingNotesEditSchema = z.object({
  markdown: z.string().max(MEETING_NOTES_MAX),
  base: z.iso.datetime().optional(),
});

export function meetingNotesVersion(notes: Pick<MeetingNotes, 'writtenAt' | 'editedAt'>): string {
  return notes.editedAt ?? notes.writtenAt;
}
export type MeetingNotesEdit = z.infer<typeof meetingNotesEditSchema>;

export const meetingAttachRequestSchema = z.object({ attachmentId: z.uuid() });

export const meetingLinesPageSchema = z.object({
  lines: z.array(meetingLineSchema),
  more: z.boolean(),
});
export type MeetingLinesPage = z.infer<typeof meetingLinesPageSchema>;

export const meetingListItemSchema = z.object({
  meeting: meetingSchema,
  snippets: z.array(z.string()),
});
export type MeetingListItem = z.infer<typeof meetingListItemSchema>;

export const meetingListSchema = z.object({
  items: z.array(meetingListItemSchema),
  nextBefore: z.iso.datetime().nullable(),
});
export type MeetingList = z.infer<typeof meetingListSchema>;

export function meetingDurationMs(meeting: Pick<Meeting, 'startedAt' | 'endedAt'>, now: number) {
  const end = meeting.endedAt ? Date.parse(meeting.endedAt) : now;
  return Math.max(0, end - Date.parse(meeting.startedAt));
}

export const meetingPrepKeySchema = z.strictObject({
  eventKey: startMeetingRequestSchema.shape.eventKey.unwrap(),
});
export const meetingPrepSchema = z.object({
  goal: z.string().max(MEETING_GOAL_MAX),
  userNotes: z.string().max(MEETING_USER_NOTES_MAX),
  attachments: z.array(meetingAttachmentSchema).max(MEETING_ATTACHMENTS_MAX),
});
export type MeetingPrep = z.infer<typeof meetingPrepSchema>;
export const meetingPrepSaveSchema = meetingPrepKeySchema.extend({
  goal: meetingPrepSchema.shape.goal,
  userNotes: meetingPrepSchema.shape.userNotes,
  attachmentIds: z.array(z.uuid()).max(MEETING_ATTACHMENTS_MAX),
  end: z.iso.datetime({ offset: true }),
});
