import { useQueryClient } from '@tanstack/react-query';
import type { Approval } from '@spark-outpost/contracts';
import { invalidateChatDetail } from '../../api/chat-detail.ts';
import { AnswerButtons } from '../approvals/AnswerButtons.tsx';
import { answerChoices } from '../approvals/answer-choices.ts';
import { useApprovalAnswer } from '../approvals/use-approval-answer.ts';
import { PLAN_REPLY_HINT } from './plan-reply.ts';
import { usePlanAwaitingReply } from './use-plan-reply.ts';

interface PlanAnswerProps {
  approval: Approval;
  conversationId: string;
}

export function PlanAnswer({ approval, conversationId }: PlanAnswerProps) {
  const queryClient = useQueryClient();
  const { busy, answer, answered, error } = useApprovalAnswer(approval, () => {
    void invalidateChatDetail(queryClient, conversationId);
  });
  const typedReply = usePlanAwaitingReply()?.approval.id === approval.id;
  if (answered) return null;
  return (
    <div className="plan-answer" role="group" aria-label="Answer the plan">
      <AnswerButtons choices={answerChoices(approval)} busy={busy} keys={false} onAnswer={answer} />
      {typedReply && <p className="plan-answer-hint">{PLAN_REPLY_HINT}</p>}
      {error && (
        <p className="plan-answer-err" role="alert">
          {error.message}
        </p>
      )}
    </div>
  );
}
