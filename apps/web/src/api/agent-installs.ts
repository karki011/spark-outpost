import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import {
  agentInstallListSchema,
  agentInstallPreviewSchema,
  agentInstallSchema,
  installedAgentListSchema,
  registryAgentListSchema,
  registryIconSchema,
  type AgentInstall,
  type AgentInstallList,
  type AgentInstallPreview,
  type ConfirmedAgent,
  type InstalledAgentList,
  type RegistryAgentList,
  type RegistryIcon,
  type StartAgentInstallRequest,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import type { PlaceConnection } from '../places/place.ts';

export const registryAgentsKey = ['custom-agents', 'registry'] as const;
export const agentInstallsKey = ['custom-agents', 'installs'] as const;
export const installedAgentsKey = ['custom-agents', 'installed'] as const;
export const installPreviewKey = (registryId: string) =>
  ['custom-agents', 'preview', registryId] as const;
export const registryIconKey = (registryId: string) =>
  ['custom-agents', 'registry-icon', registryId] as const;

const INSTALLED_STALE_MS = 60 * 1000;

const post = (body: object = {}): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
const entry = (registryId: string) => `/custom-agents/registry/${encodeURIComponent(registryId)}`;

export function createAgentInstallsApi({ request }: PlaceConnection) {
  return {
    registry: (): Promise<RegistryAgentList> =>
      request(registryAgentListSchema, '/custom-agents/registry'),
    refreshRegistry: (): Promise<RegistryAgentList> =>
      request(registryAgentListSchema, '/custom-agents/registry/refresh', post()),
    preview: (registryId: string): Promise<AgentInstallPreview> =>
      request(agentInstallPreviewSchema, `${entry(registryId)}/preview`),
    icon: (registryId: string): Promise<RegistryIcon> =>
      request(registryIconSchema, `${entry(registryId)}/icon`),
    install: (registryId: string, body: StartAgentInstallRequest): Promise<AgentInstall> =>
      request(agentInstallSchema, `${entry(registryId)}/install`, post(body)),
    installs: (): Promise<AgentInstallList> =>
      request(agentInstallListSchema, '/custom-agents/installs'),
    cancel: (id: string): Promise<AgentInstall> =>
      request(agentInstallSchema, `/custom-agents/installs/${id}/cancel`, post()),
    dismiss: (id: string): Promise<null> =>
      request(z.null(), `/custom-agents/installs/${id}`, { method: 'DELETE' }),
    installed: (): Promise<InstalledAgentList> =>
      request(installedAgentListSchema, '/custom-agents/installed'),
    update: (agentId: string, body: ConfirmedAgent): Promise<AgentInstall> =>
      request(agentInstallSchema, `/custom-agents/${agentId}/update`, post(body)),
    reinstall: (agentId: string): Promise<AgentInstall> =>
      request(agentInstallSchema, `/custom-agents/${agentId}/reinstall`, post()),
  };
}

export const agentInstallsApi = apiFor(LOCAL_CONNECTION, createAgentInstallsApi);

export function useInstalledAgents(enabled = true) {
  const api = usePlaceApi(createAgentInstallsApi);
  return useQuery({
    queryKey: installedAgentsKey,
    queryFn: api.installed,
    staleTime: INSTALLED_STALE_MS,
    enabled,
  });
}
