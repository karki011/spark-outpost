import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CloudChatPage } from '@spark-outpost/contracts';
import { useWindowFocused } from '../hosted/use-window-focused.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import { cloudChatKeys, createCloudChatsApi } from './cloud-chats-api.ts';

const cloudChatsApi = apiFor(LOCAL_CONNECTION, createCloudChatsApi);

const WORKING_POLL_MS = 3_000;
const IDLE_POLL_MS = 20_000;

export type CloudChange =
  | { kind: 'send'; text: string; messageId: string }
  | { kind: 'stop' }
  | { kind: 'answer'; cardId: string; answer: 'allow' | 'deny' };

function apply(id: string, change: CloudChange): Promise<CloudChatPage> {
  if (change.kind === 'send') return cloudChatsApi.send(id, change.messageId, change.text);
  if (change.kind === 'stop') return cloudChatsApi.stop(id);
  return cloudChatsApi.answer(id, change.cardId, { answer: change.answer });
}

export function failedWhat(change: CloudChange): string {
  if (change.kind === 'send') return 'send your message';
  if (change.kind === 'stop') return 'stop the cloud run';
  return 'answer the card';
}

export function useCloudChat(id: string) {
  const client = useQueryClient();
  const focused = useWindowFocused();
  const key = cloudChatKeys.page(id);
  const page = useQuery({
    queryKey: key,
    queryFn: () => cloudChatsApi.page(id),
    refetchInterval: (query) => {
      if (!focused) return false;
      const data = query.state.data;
      return data?.view?.working || data?.chat.start === 'starting'
        ? WORKING_POLL_MS
        : IDLE_POLL_MS;
    },
    refetchIntervalInBackground: false,
  });
  const change = useMutation({
    mutationFn: (next: CloudChange) => apply(id, next),
    onSuccess: async (next) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, next);
      void client.invalidateQueries({ queryKey: cloudChatKeys.list });
    },
    onError: () => void page.refetch(),
  });
  return { page, change };
}

export function useCloudRetry(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => cloudChatsApi.retry(id),
    onSuccess: () => void client.invalidateQueries({ queryKey: cloudChatKeys.all }),
  });
}
