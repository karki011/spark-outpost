import {
  prRefreshResultSchema,
  prWatchListSchema,
  type CheckEdit,
  type PrRefreshResult,
  type PrWatchList,
} from '@spark-outpost/contracts';
import { queryKeys } from '../../api/client.ts';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { apiFor } from '../../places/place-queries.ts';
import type { PlaceConnection } from '../../places/place.ts';

export const prWatchesKey = (conversationId: string) =>
  [...queryKeys.conversation(conversationId), 'pull-requests'] as const;

export function createPrFollowUpApi({ request }: PlaceConnection) {
  return {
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
}

export const prFollowUpApi = apiFor(LOCAL_CONNECTION, createPrFollowUpApi);

export const prWatchesQueryFor = (
  api: ReturnType<typeof createPrFollowUpApi>,
  conversationId: string,
) => ({
  queryKey: prWatchesKey(conversationId),
  queryFn: () => api.get(conversationId),
});

export const prWatchesQuery = (conversationId: string) =>
  prWatchesQueryFor(prFollowUpApi, conversationId);
