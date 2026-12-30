import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ConversationDetail, Run } from '@spark-outpost/contracts';
import { useApi, type Api } from '../../api/client.ts';
import { invalidateChatDetail } from '../../api/chat-detail.ts';
import { workingSparkMembers } from '../../crew/conversation-crew.ts';
import { STOP_TIMEOUT_MS, stopErrorText } from '../use-stop.ts';

export interface LineStop {
  label: string;
  stopping: boolean;
  error?: string | null;
  stop(): void;
}

export interface LineStops {
  turn: LineStop;
  sparks: LineStop | null;
}

export const STOP_TURN = 'Stop the turn';

export function sparkStopLabel(names: readonly string[]): string {
  return names.length === 1 ? `Stop ${names[0]}` : `Stop ${names.length} Sparks`;
}

interface Cancelled {
  done: string[];
  failure: Error | null;
}

async function cancelEach(api: Api, runIds: readonly string[]): Promise<Cancelled> {
  const results = await Promise.allSettled(
    runIds.map((runId) => api.cancelRun(runId, AbortSignal.timeout(STOP_TIMEOUT_MS))),
  );
  const rejected = results.find((result) => result.status === 'rejected');
  return {
    done: runIds.filter((_, index) => results[index]!.status === 'fulfilled'),
    failure: rejected ? (rejected.reason as Error) : null,
  };
}

export function useLineStops(detail: ConversationDetail, run: Run): LineStops {
  const queryClient = useQueryClient();
  const api = useApi();
  const conversationId = detail.conversation.id;
  const [accepted, setAccepted] = useState<ReadonlySet<string>>(new Set());
  const cancel = useMutation({
    mutationFn: async (runIds: string[]) => {
      const { done, failure } = await cancelEach(api, runIds);
      setAccepted((before) => new Set([...before, ...done]));
      if (failure) throw failure;
    },
    onSettled: () => invalidateChatDetail(queryClient, conversationId),
  });
  const asked = new Set(detail.runs.filter((each) => each.cancelRequested).map((each) => each.id));
  const sending = new Set(cancel.isPending ? cancel.variables : []);
  const failed = new Set(cancel.isError ? cancel.variables : []);
  const stopOf = (label: string, runIds: string[]): LineStop => {
    const stopping = runIds.every(
      (runId) => asked.has(runId) || accepted.has(runId) || sending.has(runId),
    );
    const error = !stopping && cancel.error && runIds.some((runId) => failed.has(runId));
    return {
      label,
      stopping,
      error: error ? stopErrorText(cancel.error) : null,
      stop: () => {
        const left = runIds.filter((runId) => !asked.has(runId) && !accepted.has(runId));
        if (!stopping && left.length > 0) cancel.mutate(left);
      },
    };
  };
  const members = workingSparkMembers(detail.orchestrations?.[run.id]).filter(
    (member) => member.runId !== run.id,
  );
  return {
    turn: stopOf(STOP_TURN, [run.id]),
    sparks:
      members.length === 0
        ? null
        : stopOf(
            sparkStopLabel(members.map((member) => member.name)),
            members.map((member) => member.runId),
          ),
  };
}
