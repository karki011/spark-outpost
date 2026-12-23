import type { Router } from 'express';
import {
  assistantRequestSchema,
  assistantViewSchema,
  type AssistantView,
} from '@spark-outpost/contracts';
import { parseBody } from '../api/validation.ts';
import { isRemote } from '../remote/principal.ts';
import type { MeetingRouteDeps } from './routes.ts';
import { MeetingError } from './service.ts';
import { lastLines, meetingAttachments, recordingMeeting } from './store.ts';

const SCREEN_REQUEST_MS = 60_000;

type ScreenRequest = NonNullable<AssistantView['screenRequest']> & { id: string };

export function mountAssistant(router: Router, { db, workspaceId, meetings }: MeetingRouteDeps) {
  const assistant = meetings.assistant;
  let screen: ScreenRequest | null = null;
  let expiry: NodeJS.Timeout | undefined;
  const setScreen = (next: ScreenRequest) => {
    clearTimeout(expiry);
    screen = next;
    if (next.state === 'waiting')
      expiry = setTimeout(
        () => setScreen({ ...next, state: 'declined' }),
        SCREEN_REQUEST_MS,
      ).unref();
    meetings.announce(next.id);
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
        screenRequest: screen?.id === id ? screen : null,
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
        setScreen({ id, requestId: action.requestId, state: 'waiting' });
        break;
      case 'dismissScreen':
        if (screen?.id !== id || screen.requestId !== action.requestId) break;
        if (action.added) setScreen({ ...screen, state: 'added' });
        else if (screen.state === 'waiting') setScreen({ ...screen, state: 'declined' });
        break;
      default:
        await assistant.act(id, action);
    }
    res.json(null);
  });
  return {
    screenRequested: (id: string | null) => screen?.id === id && screen?.state === 'waiting',
  };
}
