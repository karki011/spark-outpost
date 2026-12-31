import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Approval, ApprovalDecidedValue, ApprovalScope } from '@spark-outpost/contracts';
import { createApprovalsApi } from '../../api/approvals.ts';
import { projectKeys } from '../../api/projects.ts';
import { useTypedPlanAnswer } from '../plans/use-plan-reply.ts';
import { useCardPlace } from './use-card-place.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';

export function useApprovalAnswer(
  approval: Approval,
  onDecided: (decided: ApprovalDecidedValue) => void,
) {
  const queryClient = useQueryClient();
  const where = useCardPlace(approval);
  const approvalsApi = usePlaceApi(createApprovalsApi);
  const decide = useMutation({
    mutationFn: async ({ optionId, scope }: { optionId: string; scope: ApprovalScope }) => {
      await where.confirm();
      return approvalsApi.decide(approval.id, {
        optionId,
        scope,
        payloadHash: approval.payloadHash,
      });
    },
    onSuccess: (decided, { scope }) => {
      onDecided(decided);
      if (scope === 'project') void queryClient.invalidateQueries({ queryKey: projectKeys.all });
    },
  });
  const typed = useTypedPlanAnswer(approval.id);
  const busy = decide.isPending || typed.busy;
  const answer = (optionId: string, scope: ApprovalScope = 'once') => {
    if (!busy) decide.mutate({ optionId, scope });
  };
  return {
    where,
    busy,
    answer,
    answered: decide.isSuccess || typed.answered,
    error: decide.error ?? typed.error,
  };
}
