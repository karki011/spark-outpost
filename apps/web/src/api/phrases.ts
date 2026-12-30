import { phrasesResponseSchema, type PhrasesResponse } from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const phrasesKey = (conversationId: string, projectIds: readonly string[]) =>
  ['composer-phrases', conversationId, projectIds.join(',')] as const;

export function createPhrasesApi({ request }: PlaceConnection) {
  return {
    list: (
      conversationId: string,
      projectIds: readonly string[],
      signal: AbortSignal,
    ): Promise<PhrasesResponse> => {
      const query = new URLSearchParams({ conversationId });
      if (projectIds.length > 0) query.set('projectIds', projectIds.join(','));
      return request(phrasesResponseSchema, `/composer/phrases?${query}`, { signal });
    },
  };
}

export const phrasesApi = apiFor(LOCAL_CONNECTION, createPhrasesApi);
