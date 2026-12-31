import { useQuery } from '@tanstack/react-query';
import type { Compaction, ConversationDetail, PromptCacheLast } from '@spark-outpost/contracts';
import { queryKeys, useApi } from '../../api/client.ts';
import { compactedSinceReply } from '../../usage/format.ts';
import { activeRun } from '../turns.ts';

export function chatIdle(detail: ConversationDetail): boolean {
  if (activeRun(detail)) return false;
  if ((detail.conversation.latestRun?.waitingOn ?? 0) > 0) return false;
  return !detail.approvals.some((approval) => approval.status === 'pending');
}

export function useCompactions(conversationId: string): readonly Compaction[] | undefined {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.conversation(conversationId),
    queryFn: () => api.getConversation(conversationId),
    select: (detail) => detail.compactions,
  }).data;
}

export function useIdleCache(
  conversationId: string,
  provider: string | null,
): PromptCacheLast | null {
  const api = useApi();
  const detail = useQuery({
    queryKey: queryKeys.conversation(conversationId),
    queryFn: () => api.getConversation(conversationId),
  }).data;
  if (!detail || !chatIdle(detail)) return null;
  if (compactedSinceReply(detail.runs, detail.compactions)) return null;
  if (!provider || detail.conversation.latestRun?.provider !== provider) return null;
  return detail.promptCache?.last ?? null;
}
