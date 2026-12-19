import { MEMBER_MESSAGE_ACTIVITY } from '@spark-outpost/contracts';
import { newId } from '../persistence/ids.ts';
import type { RunInbox } from '../run-store/run-inbox.ts';
import type { Append } from './agent-turn.ts';
import { runEvents } from './run-events.ts';

export const LATE_INBOX_POLL_MS = 1000;

export interface LateInbox {
  dispose(): Promise<void>;
}

interface LateInboxOptions {
  topRunId: string;
  pollMs?: number;
  append: Append;
}

export function openLateInbox(
  inbox: Pick<RunInbox, 'deferToNextTurn'>,
  options: LateInboxOptions,
): LateInbox {
  const { topRunId, append } = options;
  const tell = async (ids: readonly string[], status: 'next_turn' | 'missed') => {
    if (ids.length === 0) return;
    await append(runEvents.activity(newId(), MEMBER_MESSAGE_ACTIVITY, { ids, status }));
  };
  const defer = async () => {
    const late = await inbox.deferToNextTurn(topRunId);
    await tell(late.nextTurn, 'next_turn');
    await tell(late.missed, 'missed');
  };
  let polling: Promise<void> | null = null;
  const poll = () => {
    polling ??= defer()
      .catch(() => undefined)
      .finally(() => {
        polling = null;
      });
    return polling;
  };
  void poll();
  const timer = setInterval(() => void poll(), options.pollMs ?? LATE_INBOX_POLL_MS);
  return {
    async dispose() {
      clearInterval(timer);
      await polling;
      await poll();
    },
  };
}

export async function withLateInbox<T>(
  inbox: Pick<RunInbox, 'deferToNextTurn'>,
  options: LateInboxOptions,
  work: () => Promise<T>,
): Promise<T> {
  const late = openLateInbox(inbox, options);
  try {
    return await work();
  } finally {
    await late.dispose();
  }
}
