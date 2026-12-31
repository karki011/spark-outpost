import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { RailFlagDecision } from '@spark-outpost/contracts';
import { createApprovalsApi } from '../../api/approvals.ts';
import { invalidateChatDetail } from '../../api/chat-detail.ts';
import { taskKeys } from '../../tasks/task-api.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';

interface FlagDecisions {
  ids: readonly string[];
  action: RailFlagDecision['action'];
}

export function useDecideFlags(conversationId: string) {
  const queryClient = useQueryClient();
  const approvalsApi = usePlaceApi(createApprovalsApi);
  return useMutation({
    mutationFn: ({ ids, action }: FlagDecisions) =>
      Promise.all(ids.map((id) => approvalsApi.decideFlag(id, { action }))),
    onSettled: () => {
      void invalidateChatDetail(queryClient, conversationId);
      void queryClient.invalidateQueries({ queryKey: taskKeys.all });
    },
  });
}
