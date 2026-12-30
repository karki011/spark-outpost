import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  SPARK_ACTION_OPTION,
  type BrowserHandoff,
  type ConversationDetail,
} from '@spark-outpost/contracts';
import { createApprovalsApi } from '../api/approvals.ts';
import { queryKeys } from '../api/client.ts';
import { mergeDecision } from '../chat/approvals/approval-events.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';

interface HandoffBannerProps {
  chatId: string;
  handoff: BrowserHandoff;
}

export function HandoffBanner({ chatId, handoff }: HandoffBannerProps) {
  const queryClient = useQueryClient();
  const approvalsApi = usePlaceApi(createApprovalsApi);
  const decide = useMutation({
    mutationFn: (optionId: string) =>
      approvalsApi.decide(handoff.approvalId, { optionId, scope: 'once' }),
    onSuccess: async (decided) => {
      const queryKey = queryKeys.conversation(chatId);
      await queryClient.cancelQueries({ queryKey, exact: true });
      queryClient.setQueryData<ConversationDetail>(queryKey, (detail) =>
        detail ? { ...detail, approvals: mergeDecision(detail.approvals, decided) } : detail,
      );
      void queryClient.invalidateQueries({ queryKey, exact: true });
    },
  });
  return (
    <div className="bp-handoff" role="region" aria-label="Sign in for the agent">
      <p>
        <b>
          {handoff.agent} is waiting for you to sign in to {handoff.site}
        </b>
        <span>Sign in below yourself. The agent never sees what you type.</span>
      </p>
      <div className="bp-handoff-actions">
        <button
          type="button"
          className="btn line sm"
          disabled={decide.isPending}
          onClick={() => decide.mutate(SPARK_ACTION_OPTION.decline)}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn primary sm"
          disabled={decide.isPending}
          onClick={() => decide.mutate(SPARK_ACTION_OPTION.confirm)}
        >
          Done
        </button>
      </div>
      {decide.error && (
        <p className="bp-handoff-error" role="alert">
          {decide.error.message}
        </p>
      )}
    </div>
  );
}
