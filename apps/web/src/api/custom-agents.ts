import { useQuery } from '@tanstack/react-query';
import { customAgentListSchema, type CustomAgent } from '@spark-outpost/contracts';
import { request } from './client.ts';

export const customAgentsKey = ['custom-agents'] as const;

const NO_AGENTS: readonly CustomAgent[] = [];
const AGENTS_STALE_MS = 60 * 1000;

async function listCustomAgents(): Promise<readonly CustomAgent[]> {
  const list = await request(customAgentListSchema, '/custom-agents').catch(() => null);
  return list?.agents ?? NO_AGENTS;
}

export function useCustomAgents(enabled = true) {
  const query = useQuery({
    queryKey: customAgentsKey,
    queryFn: listCustomAgents,
    staleTime: AGENTS_STALE_MS,
    enabled,
  });
  return { agents: query.data ?? NO_AGENTS, loading: query.isFetching };
}
