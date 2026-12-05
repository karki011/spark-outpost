import type { ConversationDetail, Message, Run } from '@spark-outpost/contracts';
import type { RunProjection } from '../chat/run-projection.ts';
import { activeRuns, topLevelRuns } from '../chat/turns.ts';

export type AskEntry =
  | { kind: 'message'; id: string; message: Message }
  | { kind: 'live'; id: string; run: Run }
  | { kind: 'failed'; id: string; error: string };

const FAILED = 'This question could not be answered.';

export function askEntries(detail: ConversationDetail | undefined): AskEntry[] {
  if (!detail) return [];
  const answered = new Set(
    detail.messages.flatMap((message) =>
      message.role === 'assistant' && message.runId ? [message.runId] : [],
    ),
  );
  const entries: AskEntry[] = detail.messages.map((message) => ({
    kind: 'message',
    id: message.id,
    message,
  }));
  const last = topLevelRuns(detail).at(-1);
  if (last?.status === 'failed') {
    entries.push({ kind: 'failed', id: last.id, error: last.error ?? FAILED });
  }
  for (const run of activeRuns(detail)) {
    if (!answered.has(run.id)) entries.push({ kind: 'live', id: run.id, run });
  }
  return entries;
}

export interface ThreadState {
  asked: number;
  waiting: boolean;
}

export function repins(before: ThreadState, now: ThreadState): boolean {
  return now.asked !== before.asked || (now.waiting && !before.waiting);
}

export interface LiveAnswerView {
  text: string;
  streaming: boolean;
}

export function liveAnswer(stream: Pick<RunProjection, 'text' | 'status'>): LiveAnswerView | null {
  if (!stream.text) return null;
  return {
    text: stream.text,
    streaming: stream.status === 'connecting' || stream.status === 'running',
  };
}
