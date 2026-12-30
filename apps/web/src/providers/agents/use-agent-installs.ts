import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  agentInstallActive,
  type AgentInstall,
  type AgentInstallList,
  type ConfirmedAgent,
} from '@spark-outpost/contracts';
import {
  createAgentInstallsApi,
  agentInstallsKey,
  installedAgentsKey,
  installPreviewKey,
  registryAgentsKey,
  registryIconKey,
} from '../../api/agent-installs.ts';
import { ApiError } from '../../api/client.ts';
import { customAgentsKey } from '../../api/custom-agents.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { apiFor, connectionOf } from '../../places/place-queries.ts';

const POLL_MS = 1000;
const NO_INSTALLS: readonly AgentInstall[] = [];

export type InstallStart =
  | { kind: 'install'; registryId: string; confirmed: ConfirmedAgent }
  | { kind: 'update'; registryId: string; agentId: string; confirmed: ConfirmedAgent }
  | { kind: 'reinstall'; agentId: string };

export function anyActive(installs: readonly AgentInstall[]): boolean {
  return installs.some((install) => agentInstallActive(install.state));
}

export function anyFinished(
  before: readonly AgentInstall[],
  after: readonly AgentInstall[],
): boolean {
  const running = new Set(after.filter((entry) => agentInstallActive(entry.state)).map(idOf));
  return before.some((entry) => agentInstallActive(entry.state) && !running.has(entry.id));
}

function idOf(install: AgentInstall): string {
  return install.id;
}

export function withInstall(
  installs: readonly AgentInstall[],
  install: AgentInstall,
): AgentInstall[] {
  return [...installs.filter((entry) => entry.registryId !== install.registryId), install];
}

function heldInstalls(queryClient: QueryClient): readonly AgentInstall[] {
  return queryClient.getQueryData<AgentInstallList>(agentInstallsKey)?.installs ?? NO_INSTALLS;
}

export function refreshAgents(queryClient: QueryClient): Promise<void> {
  void queryClient.invalidateQueries({ queryKey: installedAgentsKey });
  void queryClient.invalidateQueries({ queryKey: registryAgentsKey });
  return queryClient.invalidateQueries({ queryKey: customAgentsKey, exact: true });
}

export function useAgentInstalls(enabled = true): readonly AgentInstall[] {
  const queryClient = useQueryClient();
  const agentInstallsApi = usePlaceApi(createAgentInstallsApi);
  const query = useQuery({
    queryKey: agentInstallsKey,
    queryFn: async () => {
      const next = await agentInstallsApi.installs();
      if (anyFinished(heldInstalls(queryClient), next.installs)) await refreshAgents(queryClient);
      return next;
    },
    refetchInterval: ({ state }) => (anyActive(state.data?.installs ?? []) ? POLL_MS : false),
    enabled,
  });
  return query.data?.installs ?? NO_INSTALLS;
}

function startInstall(queryClient: QueryClient, start: InstallStart): Promise<AgentInstall> {
  const agentInstallsApi = apiFor(connectionOf(queryClient), createAgentInstallsApi);
  if (start.kind === 'reinstall') return agentInstallsApi.reinstall(start.agentId);
  if (start.kind === 'update') return agentInstallsApi.update(start.agentId, start.confirmed);
  const icon = queryClient.getQueryData<string>(registryIconKey(start.registryId)) ?? null;
  return agentInstallsApi.install(start.registryId, { ...start.confirmed, icon });
}

export type InstallActions = ReturnType<typeof useInstallActions>;

export function useInstallActions() {
  const queryClient = useQueryClient();
  const agentInstallsApi = usePlaceApi(createAgentInstallsApi);
  const replace = async (change: (installs: readonly AgentInstall[]) => AgentInstall[]) => {
    await queryClient.cancelQueries({ queryKey: agentInstallsKey });
    queryClient.setQueryData<AgentInstallList>(agentInstallsKey, {
      installs: change(heldInstalls(queryClient)),
    });
  };
  const start = useMutation({
    mutationFn: (request: InstallStart) => startInstall(queryClient, request),
    onSuccess: (install) => replace((installs) => withInstall(installs, install)),
    onError: (error, request) => {
      if (!(error instanceof ApiError) || error.status !== 409) return;
      void queryClient.invalidateQueries({ queryKey: agentInstallsKey });
      if (request.kind === 'reinstall') return;
      void queryClient.invalidateQueries({ queryKey: installPreviewKey(request.registryId) });
    },
  });
  const cancel = useMutation({
    mutationFn: agentInstallsApi.cancel,
    onSuccess: async (install) => {
      await replace((installs) => withInstall(installs, install));
      await refreshAgents(queryClient);
    },
  });
  const dismiss = useMutation({
    mutationFn: agentInstallsApi.dismiss,
    onSuccess: (_, id) => replace((installs) => installs.filter((entry) => entry.id !== id)),
    onError: () => queryClient.invalidateQueries({ queryKey: agentInstallsKey }),
  });
  return { start, cancel, dismiss };
}

export function installError(error: unknown): string | null {
  if (!error) return null;
  return error instanceof ApiError ? error.message : 'Something went wrong. Try again.';
}
