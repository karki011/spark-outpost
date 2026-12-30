import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  RepoAgentConfig,
  UpdateAgentConfigRequest,
  UpdateMcpServerRequest,
  UpdateRedirectsRequest,
  UpdateTrustRequest,
} from '@spark-outpost/contracts';
import {
  agentConfigApi,
  agentConfigKey,
  createAgentConfigApi,
  projectTrustKey,
} from '../../api/agent-config.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';

type AgentConfigApi = ReturnType<typeof createAgentConfigApi>;

const CONFIG_STALE_MS = 15_000;

export function agentConfigQuery(projectId: string, from: AgentConfigApi = agentConfigApi) {
  return {
    queryKey: agentConfigKey(projectId),
    queryFn: () => from.get(projectId),
    staleTime: CONFIG_STALE_MS,
  };
}

export function useAgentConfig(projectId: string | null) {
  const configApi = usePlaceApi(createAgentConfigApi);
  return useQuery({
    ...agentConfigQuery(projectId ?? '', configApi),
    enabled: projectId !== null,
  });
}

export type AgentConfigChange =
  | { type: 'settings'; change: UpdateAgentConfigRequest }
  | { type: 'mcp'; name: string; change: UpdateMcpServerRequest }
  | { type: 'trust'; change: UpdateTrustRequest }
  | { type: 'redirects'; change: UpdateRedirectsRequest };

function send(
  configApi: AgentConfigApi,
  projectId: string,
  request: AgentConfigChange,
): Promise<RepoAgentConfig> {
  switch (request.type) {
    case 'settings':
      return configApi.update(projectId, request.change);
    case 'mcp':
      return configApi.setMcp(projectId, request.name, request.change);
    case 'trust':
      return configApi.setTrust(projectId, request.change);
    case 'redirects':
      return configApi.setRedirects(projectId, request.change);
  }
}

export function useAgentConfigChange(projectId: string) {
  const queryClient = useQueryClient();
  const configApi = usePlaceApi(createAgentConfigApi);
  return useMutation({
    mutationFn: (request: AgentConfigChange) => send(configApi, projectId, request),
    onSuccess: (config, request) => {
      queryClient.setQueryData(agentConfigKey(projectId), config);
      if (request.type === 'trust' || request.type === 'redirects') {
        void queryClient.invalidateQueries({ queryKey: projectTrustKey });
      }
    },
    onError: () => queryClient.invalidateQueries({ queryKey: agentConfigKey(projectId) }),
  });
}
