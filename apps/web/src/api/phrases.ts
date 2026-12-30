import { phrasesResponseSchema, type PhrasesResponse } from '@spark-outpost/contracts';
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
