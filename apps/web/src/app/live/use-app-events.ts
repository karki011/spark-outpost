import { useEffect, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { parseAppEvent, type AppEvent } from '@spark-outpost/contracts';
import { runStreamClient } from '../../chat/use-run-stream.ts';
import {
  LIVE_ROOTS,
  isLiveQueryKey,
  isStepEvent,
  mergeInvalidations,
  usageChats,
} from './app-event-keys.ts';
import { refreshChatRuns } from './runs-patch.ts';
import { invalidateLive, liveOrder } from './invalidate-live.ts';
import { patchRunStep } from './step-patch.ts';
import { useStableCallback } from '../../ui/use-stable-callback.ts';
import { connectionOf } from '../../places/place-queries.ts';
import type { PlaceStream } from '../../places/place.ts';

const LIVE_STALE_MS = 5 * 60_000;
const FALLBACK_POLL_MS = 60_000;
const PAUSED_HINT_MS = 20_000;
const COALESCE_MS = 100;
const STEP_COALESCE_MS = 1_000;
const RETRY_BASE_MS = 1_000;
const RETRY_MAX_MS = 15_000;

type Timer = ReturnType<typeof setTimeout>;

export function configureLiveQueries(client: QueryClient): void {
  for (const root of LIVE_ROOTS) client.setQueryDefaults([root], { staleTime: LIVE_STALE_MS });
}

function refreshLiveQueries(client: QueryClient, fetchedBefore = Infinity): void {
  void client.invalidateQueries({
    predicate: (query) =>
      isLiveQueryKey(query.queryKey) && query.state.dataUpdatedAt < fetchedBefore,
  });
}

export type StepDetailCovered = (conversationId: string) => boolean;

const NOT_COVERED: StepDetailCovered = () => false;

export function useAppEvents(stepDetailCovered: StepDetailCovered = NOT_COVERED): {
  paused: boolean;
} {
  const queryClient = useQueryClient();
  const [paused, setPaused] = useState(false);
  const covered = useStableCallback(stepDetailCovered);

  useEffect(() => {
    let source: PlaceStream | null = null;
    let stopped = false;
    let attempts = 0;
    let pending: AppEvent[] = [];
    let steps: AppEvent[] = [];
    let receivedAt = 0;
    let flushTimer: Timer | undefined;
    let stepTimer: Timer | undefined;
    let retryTimer: Timer | undefined;
    let hintTimer: Timer | undefined;
    let fallbackTimer: ReturnType<typeof setInterval> | undefined;

    const flush = () => {
      clearTimeout(flushTimer);
      clearTimeout(stepTimer);
      flushTimer = undefined;
      stepTimer = undefined;
      const events = [...pending, ...steps];
      const since = receivedAt;
      pending = [];
      steps = [];
      const stream = runStreamClient(queryClient);
      for (const event of events) patchRunStep(queryClient, event);
      const streamed = (runId: string, conversationId: string) =>
        stream.watching(runId) || covered(conversationId);
      const invalidations = mergeInvalidations(events, streamed);
      for (const invalidation of invalidations) invalidateLive(queryClient, invalidation, since);
      for (const id of usageChats(events, invalidations)) refreshChatRuns(queryClient, id);
    };

    const markDown = () => {
      if (fallbackTimer) return;
      fallbackTimer = setInterval(() => refreshLiveQueries(queryClient), FALLBACK_POLL_MS);
      hintTimer = setTimeout(() => setPaused(true), PAUSED_HINT_MS);
    };

    const markUp = () => {
      clearInterval(fallbackTimer);
      clearTimeout(hintTimer);
      fallbackTimer = undefined;
      hintTimer = undefined;
      setPaused(false);
    };

    const connect = () => {
      const next = connectionOf(queryClient).openStream('/api/events');
      source = next;
      next.onopen = () => {
        attempts = 0;
        markUp();
        refreshLiveQueries(queryClient, Date.now());
      };
      next.onmessage = (message: MessageEvent<string>) => {
        const event = parseAppEvent(message.data);
        if (!event) return;
        receivedAt = liveOrder(queryClient);
        if (isStepEvent(event)) {
          steps.push(event);
          stepTimer ??= setTimeout(flush, STEP_COALESCE_MS);
          return;
        }
        pending.push(event);
        flushTimer ??= setTimeout(flush, COALESCE_MS);
      };
      next.onerror = () => {
        markDown();
        if (next.readyState !== EventSource.CLOSED || stopped) return;
        const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** attempts);
        attempts += 1;
        retryTimer = setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      stopped = true;
      source?.close();
      clearTimeout(flushTimer);
      clearTimeout(stepTimer);
      clearTimeout(retryTimer);
      clearTimeout(hintTimer);
      clearInterval(fallbackTimer);
    };
  }, [queryClient, covered]);

  return { paused };
}
