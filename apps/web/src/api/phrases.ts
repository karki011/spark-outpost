import { phrasesResponseSchema, type PhrasesResponse } from '@spark-outpost/contracts';
import { request } from './client.ts';

export const phrasesKey = (conversationId: string) => ['composer-phrases', conversationId] as const;

export const phrasesApi = {
  list: (conversationId: string, signal: AbortSignal): Promise<PhrasesResponse> =>
    request(
      phrasesResponseSchema,
      `/composer/phrases?conversationId=${encodeURIComponent(conversationId)}`,
      { signal },
    ),
};
