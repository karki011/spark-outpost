import { z } from 'zod';
import {
  meetingDetailSchema,
  meetingJoinNotesSchema,
  meetingLinesPageSchema,
  meetingListSchema,
  meetingModelViewSchema,
  meetingNotesSchema,
  meetingStatusSchema,
  MEETING_LIST_PAGE,
  type MeetingDetail,
  type MeetingJoinNotes,
  type MeetingLinesPage,
  type MeetingList,
  type MeetingModelSettings,
  type MeetingModelView,
  type MeetingNotes,
  type MeetingPatch,
  type MeetingStatus,
  type StartMeetingRequest,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

const empty = z.null();

function path(id: string, rest = ''): string {
  return `/meetings/${encodeURIComponent(id)}${rest}`;
}

export function listPath(query: string, before: string | undefined): string {
  const params = new URLSearchParams({ limit: String(MEETING_LIST_PAGE) });
  if (query) params.set('q', query);
  if (before) params.set('before', before);
  return `/meetings?${params}`;
}

export function createMeetingsApi({ request }: PlaceConnection) {
  function send<T>(schema: z.ZodType<T>, method: string, path: string, body?: unknown): Promise<T> {
    return request(schema, path, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  return {
    status: (): Promise<MeetingStatus> => request(meetingStatusSchema, '/meetings/status'),
    model: (): Promise<MeetingModelView> => request(meetingModelViewSchema, '/meetings/model'),
    saveModel: (settings: MeetingModelSettings): Promise<MeetingModelView> =>
      send(meetingModelViewSchema, 'PUT', '/meetings/model', settings),
    list: (query: string, before?: string): Promise<MeetingList> =>
      request(meetingListSchema, listPath(query, before)),
    detail: (id: string): Promise<MeetingDetail> => request(meetingDetailSchema, path(id)),
    start: (body: StartMeetingRequest): Promise<MeetingDetail> =>
      send(meetingDetailSchema, 'POST', '/meetings', body),
    joinNotes: (body: StartMeetingRequest): Promise<MeetingJoinNotes> =>
      send(meetingJoinNotesSchema, 'POST', '/meetings/join-notes', body),
    patch: (id: string, patch: MeetingPatch): Promise<MeetingDetail> =>
      send(meetingDetailSchema, 'PATCH', path(id), patch),
    remove: (id: string): Promise<null> => send(empty, 'DELETE', path(id)),
    stop: (id: string): Promise<MeetingDetail> =>
      send(meetingDetailSchema, 'POST', path(id, '/stop')),
    linesAfter: (id: string, after: number, limit?: number): Promise<MeetingLinesPage> => {
      const params = new URLSearchParams({ after: String(after) });
      if (limit) params.set('limit', String(limit));
      return request(meetingLinesPageSchema, path(id, `/lines?${params}`));
    },
    linesTail: (id: string): Promise<MeetingLinesPage> =>
      request(meetingLinesPageSchema, path(id, '/lines?tail=1')),
    saveNotes: (id: string, markdown: string, base: string): Promise<MeetingNotes> =>
      send(meetingNotesSchema, 'PUT', path(id, '/notes'), { markdown, base }),
    writeNotes: (id: string): Promise<null> => send(empty, 'POST', path(id, '/notes/write')),
    attach: (id: string, attachmentId: string): Promise<MeetingDetail> =>
      send(meetingDetailSchema, 'POST', path(id, '/attachments'), { attachmentId }),
    detach: (id: string, attachmentId: string): Promise<MeetingDetail> =>
      send(
        meetingDetailSchema,
        'DELETE',
        path(id, `/attachments/${encodeURIComponent(attachmentId)}`),
      ),
  };
}

export const meetingsApi = apiFor(LOCAL_CONNECTION, createMeetingsApi);
