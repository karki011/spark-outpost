import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import {
  customAgentListSchema,
  customAgentSchema,
  createTerminalResponseSchema,
  customAgentTestResultSchema,
  foundAgentListSchema,
  type CreateCustomAgentRequest,
  type CustomAgent,
  type CreateTerminalResponse,
  type CustomAgentTestResult,
  type FoundAgentList,
  type UpdateCustomAgentRequest,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import type { PlaceConnection } from '../places/place.ts';

export const customAgentsKey = ['custom-agents'] as const;
export const foundAgentsKey = ['custom-agents', 'found'] as const;

const NO_AGENTS: readonly CustomAgent[] = [];
const AGENTS_STALE_MS = 60 * 1000;

const json = (method: string, body: object = {}): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export function createCustomAgentsApi({ request }: PlaceConnection) {
  return {
    list: async (): Promise<readonly CustomAgent[]> => {
      const list = await request(customAgentListSchema, '/custom-agents').catch(() => null);
      return list?.agents ?? NO_AGENTS;
    },
    found: (): Promise<FoundAgentList> => request(foundAgentListSchema, '/custom-agents/found'),
    create: (body: CreateCustomAgentRequest): Promise<CustomAgent> =>
      request(customAgentSchema, '/custom-agents', json('POST', body)),
    update: (id: string, body: UpdateCustomAgentRequest): Promise<CustomAgent> =>
      request(customAgentSchema, `/custom-agents/${id}`, json('PATCH', body)),
    remove: (id: string): Promise<null> =>
      request(z.null(), `/custom-agents/${id}`, { method: 'DELETE' }),
    test: (id: string): Promise<CustomAgentTestResult> =>
      request(customAgentTestResultSchema, `/custom-agents/${id}/test`, json('POST')),
    authenticate: (id: string, methodId: string): Promise<CustomAgentTestResult> =>
      request(
        customAgentTestResultSchema,
        `/custom-agents/${id}/authenticate`,
        json('POST', { methodId }),
      ),
    cancelAuthenticate: (id: string): Promise<null> =>
      request(z.null(), `/custom-agents/${id}/authenticate/cancel`, json('POST')),
    signIn: (id: string, methodId: string): Promise<CreateTerminalResponse> =>
      request(
        createTerminalResponseSchema,
        `/custom-agents/${id}/sign-in`,
        json('POST', { methodId }),
      ),
  };
}

export const customAgentsApi = apiFor(LOCAL_CONNECTION, createCustomAgentsApi);

export function useCustomAgents(enabled = true) {
  const api = usePlaceApi(createCustomAgentsApi);
  const query = useQuery({
    queryKey: customAgentsKey,
    queryFn: api.list,
    staleTime: AGENTS_STALE_MS,
    enabled,
  });
  return { agents: query.data ?? NO_AGENTS, loading: query.isFetching };
}
