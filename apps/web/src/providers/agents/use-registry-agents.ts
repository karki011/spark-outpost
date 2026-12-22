import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { RegistryAgentList } from '@spark-outpost/contracts';
import {
  agentInstallsApi,
  installedAgentsKey,
  registryAgentsKey,
  registryIconKey,
} from '../../api/agent-installs.ts';
import { registryIconPng } from './registry-icon-canvas.ts';

const REGISTRY_STALE_MS = 60 * 1000;

async function loadRegistry(
  queryClient: QueryClient,
  load: () => Promise<RegistryAgentList>,
): Promise<RegistryAgentList> {
  const list = await load();
  if (list.agents.some((agent) => agent.installed)) {
    void queryClient.invalidateQueries({ queryKey: installedAgentsKey });
  }
  return list;
}

export function useRegistryAgents() {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: registryAgentsKey,
    queryFn: () => loadRegistry(queryClient, agentInstallsApi.registry),
    staleTime: REGISTRY_STALE_MS,
  });
  const refresh = useMutation({
    mutationFn: () => loadRegistry(queryClient, agentInstallsApi.refreshRegistry),
    onSuccess: (next) => queryClient.setQueryData(registryAgentsKey, next),
  });
  return { list, refresh };
}

export function useRegistryIcon(registryId: string, enabled: boolean): string | null {
  const icon = useQuery({
    queryKey: registryIconKey(registryId),
    queryFn: async () => registryIconPng(await agentInstallsApi.icon(registryId)),
    staleTime: Infinity,
    retry: false,
    enabled,
  });
  return icon.data ?? null;
}
