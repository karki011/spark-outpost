import type { Router } from 'express';
import { assistantRequestSchema, assistantViewSchema } from '@spark-outpost/contracts';
import { parseBody } from '../api/validation.ts';
import { isRemote } from '../remote/principal.ts';
import type { MeetingRouteDeps } from './routes.ts';
import { MeetingError } from './service.ts';
import { lastLines, meetingAttachments, recordingMeeting } from './store.ts';

const SCREEN_REQUEST_MS = 60_000;

export function mountAssistant(router: Router, { db, workspaceId, meetings }: MeetingRouteDeps) {
  const assistant = meetings.assistant;
  let screen: { id: string; expiry: NodeJS.Timeout } | null = null;
  const setScreen = (id: string, asked: boolean) => {
    clearTimeout(screen?.expiry);
    screen = asked
      ? { id, expiry: setTimeout(() => setScreen(id, false), SCREEN_REQUEST_MS).unref() }
      : null;
    meetings.announce(id);
  };
  router.get('/meeting-assistant', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const meeting = await recordingMeeting(db, workspaceId);
    if (!meeting || !assistant) {
      res.json(null);
      return;
    }
    const { id } = meeting;
    const [lines, files, state] = await Promise.all([
      lastLines(db, id, 60),
      meetingAttachments(db, id),
      assistant.state(id),
    ]);
    if (isRemote(res) && (await recordingMeeting(db, workspaceId))?.id !== id) {
      res.json(null);
      return;
    }
    const words =
      meetings
        .currentWords?.(id)
        .filter(
          (word) =>
            word.text &&
            !lines.some((line) => line.speaker === word.speaker && line.startMs >= word.startMs),
        ) ?? [];
    res.json(
      assistantViewSchema.parse({
        ...meeting,
        ...state,
        lines,
        files: isRemote(res)
          ? files.map(({ name }, index) => ({ id: String(index), name }))
          : files,
        words,
        screenRequested: screen?.id === id,
      }),
    );
  });
  router.post('/meeting-assistant', async (req, res) => {
    const { id, action } = parseBody(assistantRequestSchema, req);
    if (!assistant || (await recordingMeeting(db, workspaceId))?.id !== id)
      throw new MeetingError(409, 'This meeting is no longer recording.');
    if (
      isRemote(res) &&
      (action.kind === 'dismissScreen' ||
        (action.kind === 'configure' && action.phoneOnly !== undefined))
    ) {
      res.status(403).json({ message: 'Change this on your Mac.' });
      return;
    }
    switch (action.kind) {
      case 'stop':
        await meetings.started();
        await meetings.stop(id);
        break;
      case 'requestScreen':
        setScreen(id, true);
        break;
      case 'dismissScreen':
        setScreen(id, false);
        break;
      default:
        await assistant.act(id, action);
    }
    res.json(null);
  });
  return { screenRequested: (id: string | null) => screen !== null && screen.id === id };
}
