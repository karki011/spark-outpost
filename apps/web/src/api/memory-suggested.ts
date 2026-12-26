import { z } from 'zod';
import {
  aboutMeSuggestedSchema,
  keepSuggestedResponseSchema,
  type MemoryCommandResult,
  type SuggestedLine,
} from '@spark-outpost/contracts';
import { aboutMeKey } from './about-me.ts';
import { request } from './client.ts';

export const aboutMeSuggestedKey = [...aboutMeKey, 'suggested'] as const;

const dismissed = z.object({ dismissed: z.boolean() });

export const memorySuggestedApi = {
  aboutMe: async (): Promise<SuggestedLine[]> =>
    (await request(aboutMeSuggestedSchema, '/memory/suggested/about-me')).suggested,
  keep: async (id: string, operationId: string): Promise<MemoryCommandResult> => {
    const kept = await request(keepSuggestedResponseSchema, `/memory/suggested/${id}/keep`, {
      method: 'POST',
      body: JSON.stringify({ operationId }),
    });
    return kept.result;
  },
  dismiss: (id: string) =>
    request(dismissed, `/memory/suggested/${id}/dismiss`, { method: 'POST', body: '{}' }),
};
