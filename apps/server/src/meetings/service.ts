import { clearPrep, createPreparedMeeting } from './prep.ts';
import type { createAssistant } from './assistant/index.ts';
import type { MeetingLiveWords } from '@spark-outpost/contracts';
import {
  MEETING_LINES_APPEND_MAX,
  newMeetingLineSchema,
  type Meeting,
  type MeetingStatus,
  type NewMeetingLine,
  type StartMeetingRequest,
} from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { createLiveWords, type WordsListener } from './live-words.ts';
import { MEETINGS_NEED_THE_MAC_APP, MeetingSourceError, type MeetingSource } from './source.ts';
import {
  MeetingAlreadyRecording,
  appendLines,
  deleteMeeting,
  endMeeting,
  failInterruptedNotes,
  getMeeting,
  interruptRecordings,
  recordingMeeting,
} from './store.ts';

export class MeetingError extends Error {
  constructor(
    readonly status: 404 | 409 | 503,
    message: string,
  ) {
    super(message);
  }
}

export function meetingErrorStatus(error: unknown): { status: number; message: string } | null {
  return error instanceof MeetingError ? { status: error.status, message: error.message } : null;
}

export interface MeetingServiceOptions {
  assistant?: ReturnType<typeof createAssistant>;
  db: Db;
  workspaceId: string;
  source: MeetingSource | null;
  publish: (event: string) => void;
  onEnded?: (meeting: Meeting) => void;
  writeNotes?: (meetingId: string) => Promise<void>;
  linesAnnounceMs?: number;
  silenceStopMs?: number;
  readMeeting?: (meetingId: string) => Promise<Meeting | null>;
  now?: () => number;
}

const LINES_ANNOUNCE_MS = 1_000;
const SILENCE_STOP_MS = 10 * 60_000;

export interface MeetingService {
  assistant?: ReturnType<typeof createAssistant> | undefined;
  currentWords?: (id: string) => MeetingLiveWords[];
  readonly writeNotes: ((meetingId: string) => Promise<void>) | undefined;
  announce(meetingId: string): void;
  watchWords(meetingId: string, listener: WordsListener, onEnd: () => void): () => void;
  wordsWatchers(meetingId: string): number;
  status(): Promise<MeetingStatus>;
  start(request: StartMeetingRequest): Promise<Meeting>;
  started(): Promise<void>;
  stop(meetingId: string): Promise<Meeting | null>;
  remove(meetingId: string): Promise<boolean>;
  recover(): Promise<void>;
}

function validLines(lines: readonly NewMeetingLine[]): NewMeetingLine[] {
  const valid: NewMeetingLine[] = [];
  for (const line of lines) {
    const parsed = newMeetingLineSchema.safeParse(line);
    if (parsed.success) valid.push(parsed.data);
  }
  return valid;
}

export function createMeetingService(options: MeetingServiceOptions): MeetingService {
  const { db, workspaceId, source } = options;
  const linesAnnounceMs = options.linesAnnounceMs ?? LINES_ANNOUNCE_MS;
  const silenceStopMs = options.silenceStopMs ?? SILENCE_STOP_MS;
  const silenceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const announce = (meetingId: string) =>
    options.publish(
      JSON.stringify({ kind: 'meeting', conversationId: null, runId: null, meetingId }),
    );

  const now = options.now ?? Date.now;
  const words = createLiveWords();
  const pendingLines = new Map<string, ReturnType<typeof setTimeout>>();
  const linesAnnouncedAt = new Map<string, number>();

  const announceLinesNow = (meetingId: string) => {
    pendingLines.delete(meetingId);
    linesAnnouncedAt.set(meetingId, now());
    announce(meetingId);
  };

  const announceLines = (meetingId: string) => {
    if (pendingLines.has(meetingId)) return;
    const wait = (linesAnnouncedAt.get(meetingId) ?? -Infinity) + linesAnnounceMs - now();
    if (wait <= 0) {
      announceLinesNow(meetingId);
      return;
    }
    pendingLines.set(
      meetingId,
      setTimeout(() => announceLinesNow(meetingId), wait),
    );
  };

  const announceNow = (meetingId: string) => {
    clearTimeout(pendingLines.get(meetingId));
    pendingLines.delete(meetingId);
    linesAnnouncedAt.delete(meetingId);
    announce(meetingId);
  };

  const deliverTo = (meetingId: string) => async (lines: NewMeetingLine[]) => {
    const accepted = validLines(lines);
    for (let from = 0; from < accepted.length; from += MEETING_LINES_APPEND_MAX) {
      const chunk = accepted.slice(from, from + MEETING_LINES_APPEND_MAX);
      const stored = await appendLines(db, workspaceId, meetingId, chunk);
      if (!stored) return;
      if (stored.length) options.assistant?.changed(meetingId, stored[stored.length - 1]!.seq);
      if (silenceTimers.has(meetingId)) watchSilence(meetingId);
      announceLines(meetingId);
    }
  };

  const notifyEnded = (meeting: Meeting) => {
    try {
      options.onEnded?.(meeting);
    } catch {
      return;
    }
  };

  function endSilenceWatch(meetingId: string) {
    clearTimeout(silenceTimers.get(meetingId));
    silenceTimers.delete(meetingId);
  }

  function watchSilence(meetingId: string) {
    clearTimeout(silenceTimers.get(meetingId));
    const timer = setTimeout(() => {
      if (silenceTimers.get(meetingId) !== timer) return;
      const current = () => silenceTimers.get(meetingId) === timer;
      void stopQuiet(meetingId, current).then(
        () => {
          if (current()) silenceTimers.delete(meetingId);
        },
        () => {
          if (current()) watchSilence(meetingId);
        },
      );
    }, silenceStopMs);
    timer.unref?.();
    silenceTimers.set(meetingId, timer);
  }

  const readMeeting =
    options.readMeeting ?? ((meetingId: string) => getMeeting(db, workspaceId, meetingId));

  async function stopQuiet(meetingId: string, current: () => boolean): Promise<void> {
    const meeting = await readMeeting(meetingId);
    if (current() && meeting?.state === 'recording') await stopSource(meetingId, 'ended');
  }

  async function finish(meetingId: string, state: 'ended' | 'interrupted'): Promise<void> {
    endSilenceWatch(meetingId);
    options.assistant?.end(meetingId);
    words.end(meetingId);
    const ended = await endMeeting(db, workspaceId, meetingId, state);
    if (!ended) return;
    announceNow(meetingId);
    if (state === 'interrupted') return;
    notifyEnded(ended);
  }

  const sourceState = () =>
    source?.state() ?? { available: false, reason: MEETINGS_NEED_THE_MAC_APP };

  source?.onState?.(() =>
    options.publish(JSON.stringify({ kind: 'meeting', conversationId: null, runId: null })),
  );

  async function stopSource(meetingId: string, state: 'ended' | 'interrupted'): Promise<void> {
    options.assistant?.end(meetingId);
    try {
      await source?.stop(meetingId);
    } finally {
      await finish(meetingId, state);
    }
  }

  const starting = new Set<Promise<void>>();

  async function createRecording(request: StartMeetingRequest): Promise<Meeting> {
    try {
      return await createPreparedMeeting(db, workspaceId, request);
    } catch (error) {
      if (error instanceof MeetingAlreadyRecording) throw new MeetingError(409, error.message);
      throw error;
    }
  }

  async function startSource(
    active: MeetingSource,
    meetingId: string,
    lineCount: number,
  ): Promise<void> {
    words.begin(meetingId);
    watchSilence(meetingId);
    try {
      options.assistant?.start(meetingId, lineCount);
      await active.start(
        meetingId,
        deliverTo(meetingId),
        () => {
          void finish(meetingId, 'interrupted').catch(() => undefined);
        },
        (heard) => {
          words.push(meetingId, heard);
          options.assistant?.partial(meetingId);
        },
      );
    } catch (error) {
      endSilenceWatch(meetingId);
      options.assistant?.end(meetingId);
      words.end(meetingId);
      await deleteMeeting(db, workspaceId, meetingId);
      announce(meetingId);
      if (error instanceof MeetingSourceError) throw new MeetingError(503, error.message);
      throw error;
    }
  }

  return {
    writeNotes: options.writeNotes,
    announce,
    assistant: options.assistant,
    currentWords: words.current,
    watchWords: words.watch,
    wordsWatchers: words.watchers,

    async status() {
      const recording = await recordingMeeting(db, workspaceId);
      return {
        supported: source !== null,
        ...sourceState(),
        recordingId: recording?.id ?? null,
        ...(recording?.eventKey ? { recordingEventKey: recording.eventKey } : {}),
      };
    },

    async start(request) {
      const ready = sourceState();
      if (!source || !ready.available) {
        throw new MeetingError(503, ready.reason ?? MEETINGS_NEED_THE_MAC_APP);
      }
      let settle: () => void = () => undefined;
      const startup = new Promise<void>((resolve) => {
        settle = resolve;
      });
      starting.add(startup);
      try {
        const meeting = await createRecording(request);
        announce(meeting.id);
        await startSource(source, meeting.id, meeting.lineCount);
        if (meeting.eventKey)
          await clearPrep(db, workspaceId, meeting.eventKey).catch(() => undefined);
        return (await getMeeting(db, workspaceId, meeting.id)) ?? meeting;
      } finally {
        settle();
        starting.delete(startup);
      }
    },

    async started() {
      await Promise.all(starting);
    },

    async stop(meetingId) {
      const meeting = await getMeeting(db, workspaceId, meetingId);
      if (meeting?.state === 'recording') await stopSource(meetingId, 'ended');
      return meeting && (await getMeeting(db, workspaceId, meetingId));
    },

    async remove(meetingId) {
      const meeting = await getMeeting(db, workspaceId, meetingId);
      if (!meeting) return false;
      if (meeting.state === 'recording') await stopSource(meetingId, 'interrupted');
      const removed = await deleteMeeting(db, workspaceId, meetingId);
      if (!removed) return false;
      announce(meetingId);
      return true;
    },

    async recover() {
      const interrupted = await interruptRecordings(db, workspaceId);
      await failInterruptedNotes(db, workspaceId);
      for (const id of interrupted) announce(id);
    },
  };
}
