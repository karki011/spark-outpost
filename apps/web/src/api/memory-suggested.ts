import { z } from 'zod';
import {
  aboutMeSuggestedSchema,
  keepSuggestedResponseSchema,
  type MemoryCommandResult,
  type SuggestedLine,
} from '@spark-outpost/contracts';
import { aboutMeKey } from './about-me.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const aboutMeSuggestedKey = [...aboutMeKey, 'suggested'] as const;

const dismissed = z.object({ dismissed: z.boolean() });

export function createMemorySuggestedApi({ request }: PlaceConnection) {
  return {
    aboutMe: async (): Promise<SuggestedLine[]> =>
      (await request(aboutMeSuggestedSchema, '/memory/suggested/about-me')).suggested,
    keep: async (
      id: string,
      campId: string | null,
      operationId: string,
    ): Promise<MemoryCommandResult> => {
      const kept = await request(keepSuggestedResponseSchema, `/memory/suggested/${id}/keep`, {
        method: 'POST',
        body: JSON.stringify({ operationId, campId }),
      });
      return kept.result;
    },
    dismiss: (id: string, campId: string | null) =>
      request(dismissed, `/memory/suggested/${id}/dismiss`, {
        method: 'POST',
        body: JSON.stringify({ campId }),
      }),
  };
}

export const memorySuggestedApi = apiFor(LOCAL_CONNECTION, createMemorySuggestedApi);
