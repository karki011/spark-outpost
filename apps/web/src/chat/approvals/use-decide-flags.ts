import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { RailFlagDecision } from '@spark-outpost/contracts';
import { approvalsApi } from '../../api/approvals.ts';
import { invalidateChatDetail } from '../../api/chat-detail.ts';
import { taskKeys } from '../../tasks/task-api.ts';

interface FlagDecisions {
  ids: readonly string[];
  action: RailFlagDecision['action'];
}

export function useDecideFlags(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, action }: FlagDecisions) =>
      Promise.all(ids.map((id) => approvalsApi.decideFlag(id, { action }))),
    onSettled: () => {
      void invalidateChatDetail(queryClient, conversationId);
      void queryClient.invalidateQueries({ queryKey: taskKeys.all });
    },
  });
}
