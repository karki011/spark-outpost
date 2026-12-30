import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { MemberMessage } from '@spark-outpost/contracts';
import { queueDraftAfterTyped, requestComposerFocus } from '../composer/pending-draft.ts';
import { createQueueApi } from '../queue/queue-api.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { invalidateChatDetail } from '../../api/chat-detail.ts';

type QueueApi = ReturnType<typeof createQueueApi>;

type SteerAction = { kind: 'resend' | 'edit'; messages: readonly MemberMessage[] };

async function resend(
  queueApi: QueueApi,
  conversationId: string,
  messages: readonly MemberMessage[],
) {
  for (const message of messages) await queueApi.resendSteer(conversationId, message.id);
  requestComposerFocus(conversationId);
}

async function edit(
  queueApi: QueueApi,
  conversationId: string,
  messages: readonly MemberMessage[],
) {
  const dropped: string[] = [];
  try {
    for (const message of messages) {
      await queueApi.dropSteer(conversationId, message.id);
      dropped.push(message.body);
    }
  } finally {
    if (dropped.length > 0) queueDraftAfterTyped(conversationId, dropped.join('\n\n'));
  }
}

function applySteerAction(
  queueApi: QueueApi,
  conversationId: string,
  action: SteerAction,
): Promise<void> {
  return action.kind === 'resend'
    ? resend(queueApi, conversationId, action.messages)
    : edit(queueApi, conversationId, action.messages);
}

export function useSteerActions(conversationId: string) {
  const queueApi = usePlaceApi(createQueueApi);
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationKey: ['steer', conversationId],
    mutationFn: (action: SteerAction) => applySteerAction(queueApi, conversationId, action),
    onSettled: () => invalidateChatDetail(queryClient, conversationId),
  });
  return {
    pending: mutation.isPending,
    error: mutation.error?.message ?? null,
    resend: (messages: readonly MemberMessage[]) => mutation.mutate({ kind: 'resend', messages }),
    edit: (messages: readonly MemberMessage[]) => mutation.mutate({ kind: 'edit', messages }),
  };
}
