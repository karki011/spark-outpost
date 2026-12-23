import type { AppEventFeed } from '../api/app-events.ts';
import type { Db } from '../persistence/db.ts';
import { createAssistant } from './assistant/index.ts';
import type { Dependencies } from './assistant/runner.ts';
import { connectDesktopMeetings } from './desktop-source.ts';
import { fakeMeetingSource } from './fake-source.ts';
import { meetingNotesWriter } from './notes.ts';
import { createMeetingService } from './service.ts';

export function meetingRuntime(
  db: Db,
  workspaceId: string,
  events: AppEventFeed,
  deps: Dependencies,
) {
  const writeNotes = meetingNotesWriter(db, workspaceId, async (event) => {
    events.publish(JSON.stringify(event));
  });
  const assistant = createAssistant(db, workspaceId, deps);
  const meetings = createMeetingService({
    db,
    workspaceId,
    assistant,
    writeNotes,
    source: fakeMeetingSource(process.env) ?? connectDesktopMeetings(process.env, process),
    publish: (event) => events.publish(event),
    onEnded: (meeting) => void writeNotes(meeting.id).catch(() => undefined),
  });
  return { meetings, assistant };
}
