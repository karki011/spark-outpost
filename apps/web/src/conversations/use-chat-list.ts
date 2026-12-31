import { useQuery } from '@tanstack/react-query';
import { queryKeys, useApi } from '../api/client.ts';

export function useChatList() {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.conversations, queryFn: api.listConversations });
}
