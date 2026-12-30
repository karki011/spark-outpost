import { z } from 'zod';
import {
  attentionListSchema,
  type AttentionList,
  type AttentionMark,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const attentionKey = ['attention'] as const;

export function createAttentionApi({ request }: PlaceConnection) {
  return {
    list: (): Promise<AttentionList> => request(attentionListSchema, '/attention?prChecks=1'),
    mark: (key: string, mark: AttentionMark): Promise<null> =>
      request(z.null(), `/attention/${encodeURIComponent(key)}/${mark}`, {
        method: 'POST',
        body: '{}',
      }),
    readChat: (conversationId: string): Promise<null> =>
      request(z.null(), `/attention/chats/${conversationId}/read`, { method: 'POST', body: '{}' }),
  };
}

export const attentionApi = apiFor(LOCAL_CONNECTION, createAttentionApi);
