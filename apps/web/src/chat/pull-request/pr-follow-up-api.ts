import {
  prRefreshResultSchema,
  prWatchListSchema,
  type CheckEdit,
  type PrRefreshResult,
  type PrWatchList,
} from '@spark-outpost/contracts';
import { queryKeys, request } from '../../api/client.ts';

export const prWatchesKey = (conversationId: string) =>
  [...queryKeys.conversation(conversationId), 'pull-requests'] as const;

export const prFollowUpApi = {
  check: (chat: string, id: string, edit: CheckEdit): Promise<PrWatchList> =>
    request(prWatchListSchema, '/conversations/' + chat + '/pull-requests/' + id + '/check-in', {
      method: 'POST',
      body: JSON.stringify(edit),
    }),
  get: (conversationId: string): Promise<PrWatchList> =>
    request(prWatchListSchema, `/conversations/${conversationId}/pull-requests`),
  refresh: (conversationId: string): Promise<PrWatchList> =>
    request(prWatchListSchema, `/conversations/${conversationId}/pull-requests/refresh`, {
      method: 'POST',
    }),
  track: (conversationId: string, url: string): Promise<PrWatchList> =>
    request(prWatchListSchema, `/conversations/${conversationId}/pull-requests/track`, {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  refreshOne: (conversationId: string, watchId: string): Promise<PrRefreshResult> =>
    request(
      prRefreshResultSchema,
      `/conversations/${conversationId}/pull-requests/${watchId}/refresh`,
      { method: 'POST' },
    ),
};

export const prWatchesQuery = (conversationId: string) => ({
  queryKey: prWatchesKey(conversationId),
  queryFn: () => prFollowUpApi.get(conversationId),
});
