import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { api } from '../../api/client.ts';
import { invalidateChatDetail } from '../../api/chat-detail.ts';
import { workingSparkMembers } from '../../crew/conversation-crew.ts';

export interface SparkStop {
  label: string;
  stopping: boolean;
  stop(): void;
}

export function sparkStopLabel(names: readonly string[]): string {
  return names.length === 1 ? `Stop ${names[0]}` : `Stop ${names.length} Sparks`;
}

export function useStopSparks(detail: ConversationDetail, turnRunId: string): SparkStop | null {
  const queryClient = useQueryClient();
  const conversationId = detail.conversation.id;
  const stop = useMutation({
    mutationFn: (runIds: string[]) => Promise.all(runIds.map((runId) => api.cancelRun(runId))),
    onSettled: () => invalidateChatDetail(queryClient, conversationId),
  });
  const members = workingSparkMembers(detail.orchestrations?.[turnRunId]).filter(
    (member) => member.runId !== turnRunId,
  );
  if (members.length === 0) return null;
  const asked = new Set(detail.runs.filter((run) => run.cancelRequested).map((run) => run.id));
  const stopping = stop.isPending || members.every((member) => asked.has(member.runId));
  return {
    label: sparkStopLabel(members.map((member) => member.name)),
    stopping,
    stop: () => {
      if (!stopping) stop.mutate(members.map((member) => member.runId));
    },
  };
}
