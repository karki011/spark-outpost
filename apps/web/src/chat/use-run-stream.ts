import { useCallback, useState, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  isApprovalEvent,
  isTaskActivity,
  isTerminalRunEvent,
  type RunEvent,
} from '@spark-outpost/contracts';
import { queryKeys } from '../api/client.ts';
import { taskKeys } from '../tasks/task-api.ts';
import { refreshesChat } from './run-refresh.ts';
import { RunStreamClient } from './run-stream-client.ts';
import { initialRunProjection, type RunProjection } from './run-projection.ts';
import { RunProjections } from './run-projections.ts';
import { invalidateLive } from '../app/live/invalidate-live.ts';
import { connectionOf } from '../places/place-queries.ts';

const COALESCE_MS = 150;

interface PendingRefresh {
  detail: boolean;
  tasks: boolean;
}

const clients = new WeakMap<QueryClient, RunStreamClient>();
const pendingRefreshes = new WeakMap<QueryClient, Map<string, PendingRefresh>>();

function refreshNow(queryClient: QueryClient, conversationId: string, due: PendingRefresh): void {
  if (due.detail) {
    invalidateLive(queryClient, { queryKey: queryKeys.conversation(conversationId), exact: true });
  }
  if (due.tasks) invalidateLive(queryClient, { queryKey: taskKeys.all });
}

function takePending(queryClient: QueryClient, conversationId: string): PendingRefresh | null {
  const waiting = pendingRefreshes.get(queryClient);
  const due = waiting?.get(conversationId) ?? null;
  waiting?.delete(conversationId);
  return due;
}

function refreshSoon(queryClient: QueryClient, conversationId: string, add: PendingRefresh): void {
  const waiting = pendingRefreshes.get(queryClient) ?? new Map<string, PendingRefresh>();
  pendingRefreshes.set(queryClient, waiting);
  const queued = waiting.get(conversationId);
  if (queued) {
    queued.detail ||= add.detail;
    queued.tasks ||= add.tasks;
    return;
  }
  waiting.set(conversationId, { ...add });
  setTimeout(() => {
    const due = takePending(queryClient, conversationId);
    if (due) refreshNow(queryClient, conversationId, due);
  }, COALESCE_MS);
}

export function refreshAfter(
  queryClient: QueryClient,
  conversationId: string,
  event: RunEvent,
): void {
  const ended = isTerminalRunEvent(event);
  const urgent = isApprovalEvent(event) || ended;
  const wanted = {
    detail: refreshesChat(event) && !ended,
    tasks: isTaskActivity(event) || urgent,
  };
  if (urgent) {
    takePending(queryClient, conversationId);
    refreshNow(queryClient, conversationId, wanted);
  } else if (wanted.detail || wanted.tasks) {
    refreshSoon(queryClient, conversationId, wanted);
  }
  if (urgent) invalidateLive(queryClient, { queryKey: queryKeys.conversations, exact: true });
  if (ended) {
    invalidateLive(queryClient, { queryKey: queryKeys.conversation(conversationId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.allCapabilities });
  }
}

export function runStreamClient(queryClient: QueryClient): RunStreamClient {
  let client = clients.get(queryClient);
  if (!client) {
    client = new RunStreamClient(
      (conversationId, event) => refreshAfter(queryClient, conversationId, event),
      connectionOf(queryClient).openStream,
    );
    clients.set(queryClient, client);
  }
  return client;
}

const projections = new WeakMap<QueryClient, RunProjections>();

function runProjections(queryClient: QueryClient): RunProjections {
  let kept = projections.get(queryClient);
  if (!kept) {
    kept = new RunProjections(runStreamClient(queryClient));
    projections.set(queryClient, kept);
  }
  return kept;
}

export function warmRunStreams(
  queryClient: QueryClient,
  conversationId: string,
  runIds: readonly string[],
): void {
  const kept = runProjections(queryClient);
  for (const runId of runIds) kept.warm(runId, conversationId);
}

const NOT_WATCHING = () => () => undefined;

export function useRunStream(runId: string, conversationId: string, live = true): RunProjection {
  const [opened, setOpened] = useState(live);
  if (live && !opened) setOpened(true);
  const kept = runProjections(useQueryClient());
  const watch = useCallback(
    (onChange: () => void) => kept.watch(runId, conversationId, onChange),
    [kept, runId, conversationId],
  );
  return useSyncExternalStore(opened ? watch : NOT_WATCHING, () =>
    opened ? kept.read(runId) : initialRunProjection,
  );
}
