import type { QueryClient } from '@tanstack/react-query';
import { meetingKeys } from '../meetings/meeting-keys.ts';
import {
  MEETING_TITLE_MAX,
  type CalendarEvent,
  type MeetingJoinNotes,
} from '@spark-outpost/contracts';
import { createMeetingsApi } from '../meetings/index.ts';
import { apiFor, connectionOf } from '../places/place-queries.ts';
import { openJoin } from './today-model.ts';

const CALENDAR_NAME_MAX = 200;

type ProblemListener = (problem: string) => void;
const problemListeners = new Set<ProblemListener>();

export function onNotesProblem(listener: ProblemListener): () => void {
  problemListeners.add(listener);
  return () => problemListeners.delete(listener);
}

const NOTES_UNREACHABLE: MeetingJoinNotes = {
  detail: null,
  problem: 'Spark could not be reached. Try Take notes.',
};

export function notesProblemText(problem: string): string {
  return `Notes didn’t start: ${problem}`;
}

export function startJoinNotes(
  client: QueryClient,
  event: CalendarEvent,
  calendarName?: string,
): Promise<MeetingJoinNotes> {
  const title = event.title.trim().slice(0, MEETING_TITLE_MAX);
  const calendar = calendarName?.trim().slice(0, CALENDAR_NAME_MAX);
  return apiFor(connectionOf(client), createMeetingsApi)
    .joinNotes({
      eventKey: event.key,
      ...(title ? { title } : {}),
      ...(calendar ? { calendarName: calendar } : {}),
    })
    .then((result) => {
      if (result.detail) void client.invalidateQueries({ queryKey: meetingKeys.status });
      return result;
    })
    .catch(() => NOTES_UNREACHABLE);
}

export function joinMeeting(
  client: QueryClient,
  event: CalendarEvent,
  calendarName?: string,
): void {
  if (!event.link) return;
  openJoin(event.link.url);
  void startJoinNotes(client, event, calendarName).then(({ problem }) => {
    if (problem) problemListeners.forEach((listener) => listener(problem));
  });
}
