import { useEffect, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { assistantApi, assistantKeys } from '../api/assistant.ts';
import { invalidateChatDetail } from '../api/chat-detail.ts';
import { api, queryKeys } from '../api/client.ts';
import { queueApi } from '../chat/queue/queue-api.ts';
import { assistantQuery } from '../island/ask-assistant.ts';
import type { PendingAsk } from '../island/ask-history-model.ts';

interface PendingQuestion {
  id: string;
  question: string;
  spoken: boolean;
}

function useAskHistory() {
  return useInfiniteQuery({
    queryKey: assistantKeys.history,
    queryFn: ({ pageParam }) => assistantApi.history(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.older,
  });
}

export function useAssistantChat() {
  const view = useQuery({ queryKey: assistantKeys.settings, queryFn: assistantApi.settings });
  const id = view.data?.conversationId ?? null;
  const detail = useQuery({
    queryKey: queryKeys.conversation(id ?? 'none'),
    queryFn: () => api.getConversation(id!),
    enabled: id !== null,
  });
  return { id, detail: detail.data };
}

function useHistoryFollowsChat() {
  const queryClient = useQueryClient();
  const { detail } = useAssistantChat();
  const run = detail?.conversation.latestRun;
  const answered = `${run?.id}:${run?.status}:${detail?.messages.length}`;
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: assistantKeys.history });
  }, [answered, queryClient]);
}

export function useAsk() {
  const queryClient = useQueryClient();
  const history = useAskHistory();
  useHistoryFollowsChat();
  const [asks, setAsks] = useState<PendingAsk[]>([]);
  const ask = useMutation({
    mutationFn: async ({ id, question, spoken }: PendingQuestion) => {
      setAsks((list) => [...list, { id, question, at: Date.now() }]);
      const assistantId = await queryClient.ensureQueryData(assistantQuery);
      await queueApi.add(assistantId, id, question, spoken ? 'voice' : undefined);
      return assistantId;
    },
    onError: (_error, { id }) => setAsks((list) => list.filter((entry) => entry.id !== id)),
    onSuccess: (assistantId) => {
      void invalidateChatDetail(queryClient, assistantId);
      void queryClient.invalidateQueries({ queryKey: assistantKeys.settings, exact: true });
    },
  });
  const pages = history.data?.pages;
  const stored = new Set(pages?.flatMap((page) => page.exchanges.map((entry) => entry.id)));
  if (asks.some((entry) => stored.has(entry.id))) {
    setAsks(asks.filter((entry) => !stored.has(entry.id)));
  }
  const send = (question: string, spoken = false) => {
    const id = crypto.randomUUID();
    ask.mutate({ id, question, spoken });
    return id;
  };
  return { history, pages, asks, send, sending: ask.isPending, error: ask.error };
}
