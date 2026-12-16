import { objectFields } from '../agents/acp/object-fields.ts';
import type { ProtocolDirection } from '@spark-outpost/contracts';
import { fitsOneEntry, textChunk, withChunkAdded, type TextChunk } from '../audit/merge-chunks.ts';
import { createProtocolRecorder, type ProtocolEntry } from '../audit/protocol-entry.ts';
import { redactValue } from '../audit/redact.ts';
import {
  createReviewTracker,
  permissionToolCallId,
  sessionUpdateOf,
} from '../audit/review-tracker.ts';
import { LeaseLostError } from '../run-store/run-store.ts';
import type { ProtocolObserver } from '../providers/provider.ts';

export const STDERR_CAP_BYTES = 1024 * 1024;
const STDERR_PIECE_CHARS = 16_384;

export interface AuditRecorderOptions {
  write(entries: ProtocolEntry[]): Promise<void>;
  batchSize?: number;
  flushMs?: number;
  stderrCapBytes?: number;
  now?: () => Date;
}

export interface AuditRecorder extends ProtocolObserver {
  toolCallCount(): number;
  close(): Promise<void>;
  discard(): void;
}

export function createAuditRecorder(options: AuditRecorderOptions): AuditRecorder {
  const batchSize = options.batchSize ?? 50;
  const flushMs = options.flushMs ?? 250;
  const stderrCap = options.stderrCapBytes ?? STDERR_CAP_BYTES;
  const now = options.now ?? (() => new Date());
  const protocol = createProtocolRecorder();
  const sessions = new Map<
    string,
    { review: ReturnType<typeof createReviewTracker>; seenTools: Set<string> }
  >();
  let buffer: ProtocolEntry[] = [];
  let openChunk: (TextChunk & { entry: ProtocolEntry }) | null = null;
  let chain: Promise<void> = Promise.resolve();
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  let reportedError = false;
  let toolCalls = 0;

  let stderrPending = '';
  let stderrKept = 0;
  let stderrOmitted = 0;

  const writeBatch = async () => {
    if (stopped || buffer.length === 0) return;
    const batch = buffer;
    buffer = [];
    try {
      await options.write(batch);
    } catch (error) {
      if (error instanceof LeaseLostError) {
        stopped = true;
        buffer = [];
        return;
      }
      buffer = [...batch, ...buffer];
      if (!reportedError) console.error('Audit log write failed; will retry', error);
      reportedError = true;
    }
  };

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    chain = chain.then(writeBatch);
    return chain;
  };

  const continuesOpenChunk = (entry: ProtocolEntry, chunk: TextChunk | null) => {
    if (!chunk || !openChunk || openChunk.entry !== buffer.at(-1)) return false;
    return openChunk.key === chunk.key && fitsOneEntry(openChunk.entry, entry);
  };

  const enqueue = (entry: ProtocolEntry) => {
    const chunk = textChunk(entry);
    if (continuesOpenChunk(entry, chunk)) {
      const merged = withChunkAdded(openChunk!.entry, entry);
      buffer[buffer.length - 1] = merged;
      openChunk = { key: chunk!.key, text: openChunk!.text + chunk!.text, entry: merged };
    } else {
      buffer.push(entry);
      openChunk = chunk ? { ...chunk, entry } : null;
    }
    if (buffer.length >= batchSize) void flush();
    else timer ??= setTimeout(() => void flush(), flushMs);
  };

  const stderrEntry = (text: string) => {
    const payload = { text: redactValue(text) };
    enqueue({
      at: now(),
      direction: 'from_agent',
      kind: 'stderr',
      method: null,
      rpcId: null,
      sizeBytes: Buffer.byteLength(text, 'utf8'),
      truncated: false,
      payload,
    });
  };

  const takeStderr = (all: boolean) => {
    const cut = all ? stderrPending.length : stderrPending.lastIndexOf('\n') + 1;
    const forced = cut === 0 && stderrPending.length >= STDERR_PIECE_CHARS;
    const end = forced ? stderrPending.length : cut;
    if (end === 0) return;
    const text = stderrPending.slice(0, end);
    stderrPending = stderrPending.slice(end);
    for (let start = 0; start < text.length; start += STDERR_PIECE_CHARS) {
      stderrEntry(text.slice(start, start + STDERR_PIECE_CHARS));
    }
  };

  const trackAgentMessage = (direction: ProtocolDirection, message: unknown) => {
    if (direction !== 'from_agent') return false;
    const { sessionId } = objectFields(objectFields(message).params);
    const key = typeof sessionId === 'string' ? sessionId : '';
    let session = sessions.get(key);
    if (!session) {
      session = { review: createReviewTracker(), seenTools: new Set<string>() };
      sessions.set(key, session);
    }
    const { review, seenTools } = session;
    const asked = permissionToolCallId(message);
    if (asked) review.asked(asked);
    const update = objectFields(sessionUpdateOf(message));
    const { sessionUpdate, toolCallId } = update;
    if (
      sessionUpdate === 'tool_call' ||
      sessionUpdate === 'tool_call_update' ||
      sessionUpdate === 'tool_call_content_chunk'
    ) {
      if (typeof toolCallId === 'string') {
        if (sessionUpdate === 'tool_call' || !seenTools.has(toolCallId)) toolCalls += 1;
        seenTools.add(toolCallId);
      }
    }
    return review.settle(update) !== null;
  };

  return {
    message(direction, message, marks) {
      if (stopped) return;
      const entry = protocol.entry(direction, message, now());
      const unreviewed = trackAgentMessage(direction, message) || marks?.unreviewed === true;
      enqueue(unreviewed ? { ...entry, unreviewed: true } : entry);
    },
    stderr(chunk) {
      if (stopped) return;
      const bytes = Buffer.byteLength(chunk, 'utf8');
      const room = stderrCap - stderrKept;
      if (room <= 0) {
        stderrOmitted += bytes;
        return;
      }
      const kept = bytes <= room ? chunk : Buffer.from(chunk).subarray(0, room).toString('utf8');
      stderrKept += Math.min(bytes, room);
      stderrOmitted += bytes - Math.min(bytes, room);
      stderrPending += kept;
      takeStderr(false);
    },
    toolCallCount: () => toolCalls,
    async close() {
      if (stopped) return;
      takeStderr(true);
      if (stderrOmitted > 0) {
        enqueue({
          at: now(),
          direction: 'from_agent',
          kind: 'stderr',
          method: null,
          rpcId: null,
          sizeBytes: stderrOmitted,
          truncated: true,
          payload: { omittedBytes: stderrOmitted, capBytes: stderrCap },
        });
      }
      await flush();
      if (buffer.length > 0) await flush();
      stopped = true;
      buffer = [];
    },
    discard() {
      stopped = true;
      buffer = [];
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
