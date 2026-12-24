import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GithubInbox } from '@spark-outpost/contracts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { githubApi, githubKeys } from './github-api.ts';
import { hasUpdates, markSeen } from './github-model.ts';
export function useGithubInboxQuery(enabled = true) {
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

export function useGithubUpdates(): boolean {
  const { remote, session } = useRemoteClient();
  const onMac = session !== undefined && !remote;
  const inbox = useGithubInboxQuery(onMac);
  return onMac && hasUpdates(inbox.data);
}

export function useGithubInbox() {
  const queryClient = useQueryClient();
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
