import type { Queryable } from './db.ts';

export const RUN_SIGNAL_CHANNEL = 'run_signals';

export async function signalChatTurns(db: Queryable, conversationId: string): Promise<void> {
  await db.query(
    `SELECT pg_notify('${RUN_SIGNAL_CHANNEL}', id::text) FROM runs
     WHERE conversation_id = $1 AND parent_run_id IS NULL
       AND status IN ('running', 'awaiting_approval')`,
    [conversationId],
  );
}

type Listener = () => void;

const listeners = new Map<string, Set<Listener>>();

export function onRunSignal(runId: string, listener: Listener): () => void {
  const listening = listeners.get(runId) ?? new Set<Listener>();
  listeners.set(runId, listening);
  listening.add(listener);
  return () => {
    listening.delete(listener);
    if (listening.size === 0 && listeners.get(runId) === listening) listeners.delete(runId);
  };
}

export function dispatchRunSignal(runId: string): void {
  for (const listener of [...(listeners.get(runId) ?? [])]) listener();
}
