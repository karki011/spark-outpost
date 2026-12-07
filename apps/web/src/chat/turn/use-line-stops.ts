import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ConversationDetail, Run } from '@spark-outpost/contracts';
import { api } from '../../api/client.ts';
import { invalidateChatDetail } from '../../api/chat-detail.ts';
import { workingSparkMembers } from '../../crew/conversation-crew.ts';
import { STOP_TIMEOUT_MS } from '../use-stop.ts';

export interface LineStop {
  label: string;
  stopping: boolean;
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

export function useLineStops(detail: ConversationDetail, run: Run): LineStops {
  const queryClient = useQueryClient();
  const conversationId = detail.conversation.id;
  const cancel = useMutation({
    mutationFn: (runIds: string[]) =>
      Promise.all(
        runIds.map((runId) => api.cancelRun(runId, AbortSignal.timeout(STOP_TIMEOUT_MS))),
      ),
    onSettled: () => invalidateChatDetail(queryClient, conversationId),
  });
  const asked = new Set(detail.runs.filter((each) => each.cancelRequested).map((each) => each.id));
  const sending = new Set(cancel.isPending ? cancel.variables : []);
  const stopOf = (label: string, runIds: string[]): LineStop => {
    const stopping = runIds.every((runId) => asked.has(runId) || sending.has(runId));
    return {
      label,
      stopping,
      stop: () => {
        if (!stopping) cancel.mutate(runIds);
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
