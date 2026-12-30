import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GithubInbox } from '@spark-outpost/contracts';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createGithubInboxApi, githubKeys } from './github-api.ts';
import { markSeen } from './github-model.ts';
export function useGithubInboxQuery(enabled = true) {
  const githubApi = usePlaceApi(createGithubInboxApi);
  return useQuery({
    queryKey: githubKeys.inbox,
    queryFn: () => githubApi.inbox(),
    staleTime: 60000,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (data?.connected && data.fetchedAt === null) return 15000;
      return data?.items.some(
        (item) => item.review?.state === 'running' || item.review?.state === 'queued',
      )
        ? 30000
        : false;
    },
    enabled,
  });
}

export function useGithubInboxForSearch(): void {
  const { remote, session } = usePaneRemote();
  useGithubInboxQuery(session !== undefined && !remote);
}

export function useGithubInbox() {
  const queryClient = useQueryClient();
  const githubApi = usePlaceApi(createGithubInboxApi);
  const inbox = useGithubInboxQuery();

  const refresh = useMutation({
    mutationFn: () => githubApi.inbox(true),
    onSuccess: async (data) => {
      await queryClient.cancelQueries({ queryKey: githubKeys.inbox, exact: true });
      queryClient.setQueryData(githubKeys.inbox, data);
    },
  });

  const seen = useMutation({
    mutationFn: githubApi.seen,
    onMutate: async (body) => {
      await queryClient.cancelQueries({ queryKey: githubKeys.inbox });
      queryClient.setQueryData<GithubInbox>(githubKeys.inbox, (current) =>
        markSeen(current, body.id, body.headSha),
      );
    },
    onSuccess: (data) => queryClient.setQueryData(githubKeys.inbox, data),
    onError: () => void queryClient.invalidateQueries({ queryKey: githubKeys.inbox }),
  });

  return { inbox, refresh, seen };
}
