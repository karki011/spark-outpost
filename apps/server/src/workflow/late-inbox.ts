import { MEMBER_MESSAGE_ACTIVITY } from '@spark-outpost/contracts';
import { newId } from '../persistence/ids.ts';
import type { RunInbox } from '../run-store/run-inbox.ts';
import type { Append } from './agent-turn.ts';
import { runEvents } from './run-events.ts';

export const LATE_INBOX_POLL_MS = 1000;

type LateStatus = 'next_turn' | 'missed';

export interface Deferrals {
  defer(): Promise<void>;
  announce(): Promise<void>;
}

export function deferrals(
  inbox: Pick<RunInbox, 'deferToNextTurn'>,
  topRunId: string,
  append: Append,
): Deferrals {
  const untold: Record<LateStatus, Set<string>> = { next_turn: new Set(), missed: new Set() };
  const tell = async (status: LateStatus) => {
    const ids = [...untold[status]];
    if (ids.length === 0) return;
    await append(runEvents.activity(newId(), MEMBER_MESSAGE_ACTIVITY, { ids, status }), {
      bestEffort: true,
    });
    for (const id of ids) untold[status].delete(id);
  };
  const announce = async () => {
    await tell('next_turn');
    await tell('missed');
  };
  const note = async () => {
    const late = await inbox.deferToNextTurn(topRunId);
    for (const id of late.nextTurn) untold.next_turn.add(id);
    for (const id of late.missed) {
      untold.next_turn.delete(id);
      untold.missed.add(id);
    }
  };
  return {
    announce,
    async defer() {
      try {
        await note();
      } finally {
        await announce();
      }
    },
  };
}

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
  const { defer } = deferrals(inbox, options.topRunId, options.append);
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
