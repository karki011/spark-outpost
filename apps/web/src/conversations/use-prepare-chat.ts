import { useQueryClient } from '@tanstack/react-query';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { activeRuns } from '../chat/turns.ts';
import { warmRunStreams } from '../chat/use-run-stream.ts';
import { apiOf, queryKeys } from '../api/client.ts';
import { useStableCallback } from '../ui/use-stable-callback.ts';
export function usePrepareChat() {
  const client = useQueryClient();
  return useStableCallback((id: string) => {
    const key = queryKeys.conversation(id);
    void client
      .prefetchQuery({
        queryKey: key,
        queryFn: () => apiOf(client).getConversation(id),
        staleTime: 5_000,
      })
      .then(() => {
        const running = activeRuns(client.getQueryData<ConversationDetail>(key));
        warmRunStreams(
          client,
          id,
          running.map((run) => run.id),
        );
      });
  });
}
