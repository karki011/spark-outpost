import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

type Request = Record<string, unknown> & { id: string; op: string };

const SPOKEN_MS = 200;
const WORD_MS = 40;
const MEETING_LINE_MS = 1_500;
const MEETING_LINES = [
  { source: 'others', text: 'Thanks for joining. Shall we start with the roadmap?' },
  { source: 'you', text: 'Yes. I would like to settle the release date first.' },
  { source: 'others', text: 'We can ship on the fourteenth if testing finishes this week.' },
  { source: 'you', text: 'Good. I will confirm with the team and write it up.' },
];

export function fakeVoiceHelper(): ChildProcessWithoutNullStreams {
  const events = new EventEmitter();
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const say = (message: Record<string, unknown>) => stdout.write(`${JSON.stringify(message)}\n`);
  const transcript = process.env.SPARK_FAKE_VOICE_TEXT ?? 'who needs me';
  const listening = new Map<string, NodeJS.Timeout[]>();
  let speaking: { id: string; timer: NodeJS.Timeout } | null = null;
  let buffer = '';

  const end = (id: string) => {
    for (const timer of listening.get(id) ?? []) clearTimeout(timer);
    listening.delete(id);
  };

  const hush = () => {
    if (!speaking) return;
    clearTimeout(speaking.timer);
    say({ id: speaking.id, event: 'interrupted' });
    speaking = null;
  };

  const handle = (request: Request) => {
    const { id } = request;
    switch (request.op) {
      case 'status':
        return say({
          id,
          event: 'status',
          mic: 'granted',
          inputMonitoring: false,
          ...(process.env.SPARK_FAKE_VOICE_TAP === 'lost' ? { fnWatching: false } : {}),
          model: false,
          fnSetting: process.env.SPARK_FAKE_VOICE_FN ?? 'free',
          accessibility: process.env.SPARK_FAKE_VOICE_AX === '1',
          arch: 'arm64',
        });
      case 'load':
        return say({ id, event: 'loaded' });
      case 'keys': {
        const tapped = process.env.SPARK_FAKE_VOICE_TAP !== 'listen';
        say({ id, event: 'keys', taking: request.take === true && tapped });
        if (request.fn === true && process.env.SPARK_FAKE_VOICE_PRESS_FN === '1')
          setTimeout(() => say({ id, event: 'fn_twice' }), 20);
        return;
      }
      case 'listen': {
        hush();
        const text = typeof request.file === 'string' ? request.file : transcript;
        say({ id, event: 'level', level: 0.4 });
        say({ id, event: 'speech' });
        const words = text.split(' ');
        const timers = words.map((_, index) =>
          setTimeout(
            () => say({ id, event: 'partial', text: words.slice(0, index + 1).join(' ') }),
            WORD_MS * (index + 1),
          ),
        );
        if (request.purpose !== 'dictation')
          timers.push(
            setTimeout(
              () => {
                end(id);
                say({ id, event: 'final', text, reason: 'paused' });
              },
              WORD_MS * (words.length + 1),
            ),
          );
        listening.set(id, timers);
        return undefined;
      }
      case 'stop': {
        if (!listening.has(id)) return undefined;
        end(id);
        return say({ id, event: 'final', text: transcript, reason: 'stopped' });
      }
      case 'cancel': {
        if (!listening.has(id)) return undefined;
        end(id);
        return say({ id, event: 'cancelled' });
      }
      case 'wake':
        return say({ id, event: 'armed' });
      case 'follow':
      case 'quiet':
      case 'release_speaker':
      case 'disarm':
        return;
      case 'speak':
        hush();
        speaking = {
          id,
          timer: setTimeout(() => {
            speaking = null;
            say({ id, event: 'spoken' });
          }, SPOKEN_MS),
        };
        return undefined;
      case 'hush':
        hush();
        return say({ id, event: 'hushed' });
      case 'meeting.start': {
        say({ id, event: 'meeting_started' });
        say({ id, event: 'meeting_system', on: true });
        const timers = MEETING_LINES.map((line, index) =>
          setTimeout(
            () =>
              say({
                id,
                event: 'meeting_line',
                ...line,
                startMs: index * MEETING_LINE_MS,
                endMs: index * MEETING_LINE_MS + MEETING_LINE_MS - 400,
              }),
            MEETING_LINE_MS * (index + 1),
          ),
        );
        listening.set(id, timers);
        return undefined;
      }
      case 'meeting.stop':
        if (!listening.has(id)) return undefined;
        end(id);
        return say({ id, event: 'meeting_ended' });
      default:
        return say({ id, event: 'error', error: 'invalid', detail: 'unknown op' });
    }
  };

  stdin.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
      handle(JSON.parse(line) as Request);
    }
  });

  return Object.assign(events, {
    stdin,
    stdout,
    stderr,
    pid: 0,
    kill: () => {
      for (const id of [...listening.keys()]) end(id);
      if (speaking) clearTimeout(speaking.timer);
      events.emit('exit', null);
      return true;
    },
  }) as unknown as ChildProcessWithoutNullStreams;
}
