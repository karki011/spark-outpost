import { use, useContext, useSyncExternalStore } from 'react';
import { useMutationState, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { remoteCardPlace, type Approval } from '@spark-outpost/contracts';
import { createApprovalsApi } from '../../api/approvals.ts';
import { invalidateChatDetail } from '../../api/chat-detail.ts';
import { usePaneRemote } from '../../phone/use-pane-remote.ts';
import type { ComposerProps } from '../composer/composer-props.ts';
import { StatusContext } from '../status/status-context.ts';
import { asksForChanges, planAwaitingReply, planReplyKey, type PlanReply } from './plan-reply.ts';
import { PlanReviewContext } from './plan-review.ts';
import { apiFor, connectionOf } from '../../places/place-queries.ts';

type Deliver = NonNullable<ComposerProps['onQueue']>;

const NO_STORE = () => () => {};

function keepPlanning(
  queryClient: QueryClient,
  conversationId: string,
  { approval, optionId }: PlanReply,
): Promise<void> {
  const mutationKey = planReplyKey(approval.id);
  const cache = queryClient.getMutationCache();
  const sent = cache.findAll({ mutationKey }).some((mutation) => mutation.state.status !== 'error');
  if (sent) return Promise.resolve();
  const refresh = () => invalidateChatDetail(queryClient, conversationId);
  const approvalsApi = apiFor(connectionOf(queryClient), createApprovalsApi);
  return cache
    .build(queryClient, {
      mutationKey,
      mutationFn: () =>
        approvalsApi.decide(approval.id, {
          optionId,
          scope: 'once',
          payloadHash: approval.payloadHash,
        }),
    })
    .execute(undefined)
    .then(refresh, refresh);
}

export function usePlanAwaitingReply(): PlanReply | null {
  const store = use(StatusContext);
  const firstWaitingId = useSyncExternalStore(
    store?.subscribe ?? NO_STORE,
    () => store?.snapshot().pending[0]?.id ?? null,
  );
  const { approvals } = useContext(PlanReviewContext);
  const { remote, session } = usePaneRemote();
  const answersHere = (approval: Approval) => {
    if (!remote) return true;
    if (!session) return false;
    const { switches, cardAnswering: answering, passkey } = session;
    return remoteCardPlace(approval.payload, { switches, answering, passkey }).place === 'here';
  };
  return planAwaitingReply({ firstWaitingId, approvals, answersHere });
}

export interface PlanReplySend {
  waiting: boolean;
  delivery: (typed: string, queue: Deliver | undefined) => Deliver | null;
}

export function usePlanReply(conversationId: string): PlanReplySend {
  const queryClient = useQueryClient();
  const plan = usePlanAwaitingReply();
  return {
    waiting: plan !== null,
    delivery: (typed, queue) => {
      if (!plan || !queue || !asksForChanges(typed)) return null;
      return async (content, attachments, annotations, fromCommand) => {
        await queue(content, attachments, annotations, fromCommand);
        void keepPlanning(queryClient, conversationId, plan);
      };
    },
  };
}

export interface TypedPlanAnswer {
  busy: boolean;
  answered: boolean;
  error: Error | null;
}

export function useTypedPlanAnswer(approvalId: string): TypedPlanAnswer {
  const answers = useMutationState({
    filters: { mutationKey: planReplyKey(approvalId) },
    select: (mutation) => mutation.state,
  });
  const answered = answers.some((answer) => answer.status === 'success');
  return {
    busy: answers.some((answer) => answer.status === 'pending'),
    answered,
    error: answered ? null : (answers.at(-1)?.error ?? null),
  };
}
