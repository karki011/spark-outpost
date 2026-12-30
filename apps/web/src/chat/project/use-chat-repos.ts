import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConversationDetail, Project } from '@spark-outpost/contracts';
import { queryKeys, useApi } from '../../api/client.ts';
import { createProjectsApi, projectKeys } from '../../api/projects.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { applyRepoChange, type RepoChange } from './repo-list.ts';

const GIT_STALE_MS = 30_000;
export const chatReposMutationKey = (conversationId: string) =>
  ['chat-projects', conversationId] as const;

export function useProjects() {
  const projectsApi = usePlaceApi(createProjectsApi);
  return useQuery({ queryKey: projectKeys.all, queryFn: projectsApi.list });
}

export function useLinkedProjects(projectIds: readonly string[]): Project[] {
  const projects = useProjects();
  return useMemo(() => {
    const byId = new Map((projects.data ?? []).map((project) => [project.id, project]));
    return projectIds.flatMap((id) => byId.get(id) ?? []);
  }, [projects.data, projectIds]);
}

export function useProjectBranch(projectId: string | null): string | null {
  const projectsApi = usePlaceApi(createProjectsApi);
  const git = useQuery({
    queryKey: projectKeys.git(projectId ?? ''),
    queryFn: () => projectsApi.git(projectId ?? ''),
    enabled: projectId !== null,
    staleTime: GIT_STALE_MS,
  });
  return projectId ? (git.data?.branch ?? null) : null;
}

export function useChatRepos(conversationId: string) {
  const queryClient = useQueryClient();
  const api = useApi();
  const detailKey = queryKeys.conversation(conversationId);
  return useMutation({
    mutationKey: chatReposMutationKey(conversationId),
    mutationFn: async (change: RepoChange) => {
      const current =
        queryClient.getQueryData<ConversationDetail>(detailKey)?.conversation.projectIds ?? [];
      const projectIds = applyRepoChange(current, change);
      await api.updateChatSettings(conversationId, { projectIds });
      return projectIds;
    },
    onSuccess: async (projectIds) => {
      queryClient.setQueryData<ConversationDetail>(detailKey, (detail) =>
        detail ? { ...detail, conversation: { ...detail.conversation, projectIds } } : detail,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.conversations, exact: true }),
        queryClient.invalidateQueries({ queryKey: detailKey }),
      ]);
    },
  });
}
