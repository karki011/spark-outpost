import { z } from 'zod';
import {
  sparkUsageSchema,
  teammateChatSchema,
  teammateListSchema,
  teammateSchema,
  type CreateTeammateRequest,
  type SparkUsage,
  type Teammate,
  type TeammateChat,
  type TeammateList,
  type TeammateStarterId,
  type UpdateTeammateRequest,
} from '@spark-outpost/contracts';
import { forgetDraft } from '../api/client.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { PlaceConnection } from '../places/place.ts';

export const teammateKeys = {
  all: ['teammates'] as const,
  usage: (id: string) => ['teammates', 'usage', id] as const,
};

const defaultTeammateSchema = z.object({ teammateId: z.uuid().nullable() });

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export function createTeammatesApi({ request }: PlaceConnection) {
  return {
    list: (): Promise<TeammateList> => request(teammateListSchema, '/teammates'),
    create: (input: CreateTeammateRequest): Promise<Teammate> =>
      request(teammateSchema, '/teammates', json('POST', input)),
    update: (id: string, update: UpdateTeammateRequest): Promise<Teammate> =>
      request(teammateSchema, `/teammates/${id}`, json('PATCH', update)),
    remove: (id: string): Promise<null> =>
      request(z.null(), `/teammates/${id}`, { method: 'DELETE' }),
    openHome: (id: string): Promise<TeammateChat> =>
      request(teammateChatSchema, `/teammates/${id}/home`, json('POST', {})),
    talkTo: async (conversationId: string, teammateId: string | null): Promise<TeammateChat> => {
      const linked = await request(
        teammateChatSchema,
        `/conversations/${conversationId}/teammate`,
        json('PUT', { teammateId }),
      );
      forgetDraft(conversationId);
      return linked;
    },
    startWithDefault: async (conversationId: string): Promise<TeammateChat> => {
      const linked = await request(
        teammateChatSchema,
        `/conversations/${conversationId}/default-teammate`,
        json('POST', {}),
      );
      if (linked.teammate) forgetDraft(conversationId);
      return linked;
    },
    setDefault: (teammateId: string | null): Promise<{ teammateId: string | null }> =>
      request(defaultTeammateSchema, '/teammate-default', json('PUT', { teammateId })),
    usage: (id: string): Promise<SparkUsage> => request(sparkUsageSchema, `/teammates/${id}/usage`),
    dismissStarter: (starter: TeammateStarterId): Promise<null> =>
      request(z.null(), `/teammate-starters/${starter}/dismiss`, json('POST', {})),
  };
}

export const teammatesApi = apiFor(LOCAL_CONNECTION, createTeammatesApi);
