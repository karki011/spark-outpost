import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  bringChangesResultSchema,
  bringReadinessSchema,
  chatWorkspaceSchema,
  projectBranchesSchema,
  type BringChangesResult,
  type BringReadiness,
  type ChatWorkspace,
  type ProjectBranches,
  type UpdateChatWorkspaceRequest,
} from '@spark-outpost/contracts';
import { queryKeys } from '../../api/client.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import type { PlaceConnection } from '../../places/place.ts';
import { projectKeys } from '../../api/projects.ts';

export const workspaceKeys = {
  chat: (conversationId: string) => ['conversations', conversationId, 'workspace'] as const,
  branches: (projectId: string) => ['project-branches', projectId] as const,
  bring: (conversationId: string) =>
    ['conversations', conversationId, 'workspace', 'bring'] as const,
};

function createWorkspaceApi({ request }: PlaceConnection) {
  return {
    get: (conversationId: string): Promise<ChatWorkspace> =>
      request(chatWorkspaceSchema, `/conversations/${conversationId}/workspace`),
    update: (conversationId: string, body: UpdateChatWorkspaceRequest): Promise<ChatWorkspace> =>
      request(chatWorkspaceSchema, `/conversations/${conversationId}/workspace`, {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    open: (conversationId: string): Promise<null> =>
      request(z.null(), `/conversations/${conversationId}/workspace/open`, {
        method: 'POST',
        body: '{}',
      }),
    bringReadiness: (conversationId: string): Promise<BringReadiness> =>
      request(bringReadinessSchema, `/conversations/${conversationId}/workspace/bring`),
    bring: (conversationId: string): Promise<BringChangesResult> =>
      request(bringChangesResultSchema, `/conversations/${conversationId}/workspace/bring`, {
        method: 'POST',
        body: '{}',
      }),
    branches: (projectId: string, fetch = false): Promise<ProjectBranches> =>
      request(projectBranchesSchema, `/projects/${projectId}/branches${fetch ? '?fetch=1' : ''}`),
  };
}

export function useChatWorkspace(conversationId: string, enabled = true) {
  const api = usePlaceApi(createWorkspaceApi);
  return useQuery({
    queryKey: workspaceKeys.chat(conversationId),
    queryFn: () => api.get(conversationId),
    enabled,
  });
}

export function useProjectBranches(projectId: string | null, enabled: boolean) {
  const api = usePlaceApi(createWorkspaceApi);
  return useQuery({
    queryKey: workspaceKeys.branches(projectId ?? ''),
    queryFn: () => api.branches(projectId ?? ''),
    enabled: enabled && projectId !== null,
  });
}

export function useFetchBranches(projectId: string | null) {
  const api = usePlaceApi(createWorkspaceApi);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.branches(projectId ?? '', true),
    onSuccess: (branches) => {
      queryClient.setQueryData(workspaceKeys.branches(projectId ?? ''), branches);
    },
  });
}

export function useUpdateWorkspace(conversationId: string) {
  const api = usePlaceApi(createWorkspaceApi);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateChatWorkspaceRequest) => api.update(conversationId, body),
    onSuccess: (workspace, body) => {
      queryClient.setQueryData(workspaceKeys.chat(conversationId), workspace);
      if (body.place) void queryClient.invalidateQueries({ queryKey: projectKeys.all });
    },
  });
}

export function useOpenWorktree(conversationId: string) {
  const api = usePlaceApi(createWorkspaceApi);
  return useMutation({ mutationFn: () => api.open(conversationId) });
}

export function useBringReadiness(conversationId: string) {
  const api = usePlaceApi(createWorkspaceApi);
  return useQuery({
    queryKey: workspaceKeys.bring(conversationId),
    queryFn: () => api.bringReadiness(conversationId),
    staleTime: 0,
  });
}

export function useBringChanges(conversationId: string) {
  const api = usePlaceApi(createWorkspaceApi);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.bring(conversationId),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.conversation(conversationId) }),
  });
}
