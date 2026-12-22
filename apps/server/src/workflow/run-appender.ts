import { EventType, isTerminalRunEvent, type RunEvent } from '@spark-outpost/contracts';
import type { Lease } from '../persistence/jobs.ts';
import type { AppendOptions } from '../persistence/run-events.ts';
import type { RunStore } from '../run-store/run-store.ts';
import type { Append } from './agent-turn.ts';
import { trackOpenSpans } from './open-spans.ts';

export const TEXT_FLUSH_MS = 50;
export const TEXT_FLUSH_CHARS = 8_192;

type Write = (events: readonly RunEvent[], options?: AppendOptions) => Promise<number>;

export interface TextBufferOptions {
  flushMs?: number;
  flushChars?: number;
  now?: () => number;
}

const unflushed = new Set<() => Promise<void>>();

export async function flushBufferedText(): Promise<void> {
  await Promise.all([...unflushed].map((flush) => flush()));
}

type StreamedText = Extract<
  RunEvent,
  { type: typeof EventType.TEXT_MESSAGE_CONTENT | typeof EventType.REASONING_MESSAGE_CONTENT }
>;

function isStreamedText(
  event: RunEvent,
  options: AppendOptions | undefined,
): event is StreamedText {
  const streamed =
    event.type === EventType.TEXT_MESSAGE_CONTENT ||
    event.type === EventType.REASONING_MESSAGE_CONTENT;
  return streamed && options === undefined;
}

function streamKey(event: StreamedText): string {
  return JSON.stringify({ ...event, delta: '' });
}

export function mergeTextDeltas(events: readonly StreamedText[]): StreamedText[] {
  const merged: StreamedText[] = [];
  let lastKey: string | null = null;
  for (const event of events) {
    const key = streamKey(event);
    const last = merged.at(-1);
    if (last && key === lastKey) {
      merged[merged.length - 1] = { ...last, delta: last.delta + event.delta };
      continue;
    }
    merged.push(event);
    lastKey = key;
  }
  return merged;
}

export function bufferingText(write: Write, options: TextBufferOptions = {}): Append {
  const flushMs = options.flushMs ?? TEXT_FLUSH_MS;
  const flushChars = options.flushChars ?? TEXT_FLUSH_CHARS;
  const now = options.now ?? Date.now;
  let waiting: StreamedText[] = [];
  let waitingChars = 0;
  let timer: NodeJS.Timeout | null = null;
  let flushedAt = -Infinity;
  let lastWrite: Promise<unknown> = Promise.resolve();
  let failure: { error: unknown } | null = null;
  const spans = trackOpenSpans();

  const take = (): RunEvent[] => {
    const taken = mergeTextDeltas(waiting);
    waiting = [];
    waitingChars = 0;
    if (timer) clearTimeout(timer);
    timer = null;
    unflushed.delete(flush);
    return taken;
  };

  const inOrder = (events: readonly RunEvent[], appendOptions?: AppendOptions) => {
    const writing = lastWrite.then(() => write(events, appendOptions));
    lastWrite = writing.catch(() => undefined);
    return writing;
  };

  const inOrderEvents = (events: readonly RunEvent[], appendOptions?: AppendOptions) => {
    flushedAt = -Infinity;
    return inOrder(events, appendOptions);
  };

  const flush = async (): Promise<void> => {
    const taken = take();
    if (taken.length === 0) return;
    flushedAt = now();
    await inOrder(taken).catch((error: unknown) => {
      failure ??= { error };
    });
  };

  const raiseFailure = () => {
    if (!failure) return;
    const { error } = failure;
    failure = null;
    throw error;
  };

  return async (event, appendOptions) => {
    if (appendOptions?.bestEffort) {
      const [, written] = await Promise.all([flush(), inOrderEvents([event])]);
      return written;
    }
    raiseFailure();
    if (!isStreamedText(event, appendOptions)) {
      const closing = isTerminalRunEvent(event) ? spans.closers() : [];
      spans.observe(event);
      return inOrderEvents([...take(), ...closing, event], appendOptions);
    }
    waiting.push(event);
    waitingChars += event.delta.length;
    unflushed.add(flush);
    if (waitingChars >= flushChars) {
      await flush();
      raiseFailure();
      return null;
    }
    timer ??= setTimeout(() => void flush(), Math.max(0, flushedAt + flushMs - now()));
    return null;
  };
}

export function storeAppender(
  store: RunStore,
  lease: Lease,
  options: TextBufferOptions = {},
): Append {
  return bufferingText(
    (events, appendOptions) => store.appendEvents(lease, events, appendOptions),
    options,
  );
}
