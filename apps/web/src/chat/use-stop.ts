import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { queryKeys, useApi, type Api } from '../api/client.ts';
import { activeRuns } from './turns.ts';
import { invalidateChatDetail } from '../api/chat-detail.ts';

export const STOP_TIMEOUT_MS = 10_000;
const STOP_POLL_MS = 1_000;
const STOP_UNCONFIRMED = "Spark didn't confirm the stop. Try Stop again.";

const pendingStops = new Map<string, Promise<unknown>>();

export async function stopSent(conversationId: string): Promise<void> {
  await pendingStops.get(conversationId)?.catch(() => undefined);
}

function sendStop(api: Api, conversationId: string, runIds: readonly string[]) {
  const sent = Promise.all(
    runIds.map((runId) => api.cancelRun(runId, AbortSignal.timeout(STOP_TIMEOUT_MS))),
  );
  const pending = sent.finally(() => {
    if (pendingStops.get(conversationId) === pending) pendingStops.delete(conversationId);
  });
  pendingStops.set(conversationId, pending);
  return pending;
}

export interface StopControl {
  stopping: boolean;
  error: string | null;
  stop(): void;
}

function markStopping(detail: ConversationDetail, runIds: readonly string[], on: boolean) {
  return {
    ...detail,
    runs: detail.runs.map((run) =>
      runIds.includes(run.id) ? { ...run, cancelRequested: on } : run,
    ),
  };
}

export function stopErrorText(error: Error): string {
  return error.name === 'TimeoutError' || error.name === 'AbortError'
    ? STOP_UNCONFIRMED
    : `Couldn't stop: ${error.message}`;
}

export function useStop(
  conversationId: string,
  detail: ConversationDetail | undefined,
  refresh: () => Promise<unknown>,
): StopControl {
  const queryClient = useQueryClient();
  const api = useApi();
  const key = queryKeys.conversation(conversationId);
  const active = activeRuns(detail);
  const stop = useMutation({
    mutationFn: (runIds: string[]) => sendStop(api, conversationId, runIds),
    onMutate: (runIds) => {
      queryClient.setQueryData<ConversationDetail>(
        key,
        (current) => current && markStopping(current, runIds, true),
      );
    },
    onError: (_error, runIds) => {
      queryClient.setQueryData<ConversationDetail>(
        key,
        (current) => current && markStopping(current, runIds, false),
      );
    },
    onSettled: refresh,
  });
  const stopping =
    active.length > 0 && (stop.isPending || active.every((run) => run.cancelRequested));

  useEffect(() => {
    if (!stopping) return;
    const timer = setInterval(() => {
      void invalidateChatDetail(queryClient, conversationId);
    }, STOP_POLL_MS);
    return () => clearInterval(timer);
  }, [stopping, queryClient, conversationId]);

  return {
    stopping,
    error: stop.error && active.length > 0 ? stopErrorText(stop.error) : null,
    stop: () => {
      if (active.length === 0 || stopping) return;
      stop.mutate(active.map((run) => run.id));
    },
  };
}
