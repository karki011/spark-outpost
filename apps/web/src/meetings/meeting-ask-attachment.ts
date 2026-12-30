import { MEETING_LINES_PAGE, type Attachment, type MeetingLine } from '@spark-outpost/contracts';
import { uploadAttachment } from '../api/attachments.ts';
import { meetingAskNote, transcriptText } from './meeting-ask.ts';
import type { createMeetingsApi } from './meetings-api.ts';

type MeetingsApi = ReturnType<typeof createMeetingsApi>;

export async function newestLines(
  meetingsApi: MeetingsApi,
  meetingId: string,
): Promise<MeetingLine[]> {
  let lines = (await meetingsApi.linesTail(meetingId)).lines;
  for (;;) {
    const first = lines[0]?.seq;
    if (first === undefined || first <= 1 || transcriptText(lines).cut) return lines;
    const from = Math.max(0, first - 1 - MEETING_LINES_PAGE);
    const page = await meetingsApi.linesAfter(meetingId, from, first - 1 - from);
    const earlier = page.lines.filter((line) => line.seq < first);
    if (earlier.length === 0) return lines;
    lines = [...earlier, ...lines];
  }
}

export async function meetingAttachment(
  meetingsApi: MeetingsApi,
  meetingId: string,
): Promise<Attachment> {
  const [detail, lines] = await Promise.all([
    meetingsApi.detail(meetingId),
    newestLines(meetingsApi, meetingId),
  ]);
  const file = new File([meetingAskNote(detail, lines)], 'meeting.txt', { type: 'text/plain' });
  return uploadAttachment(file, { mediaType: 'text/plain' });
}
