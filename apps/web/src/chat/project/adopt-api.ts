import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  adoptPullResultSchema,
  openPullsSchema,
  type AdoptPullResult,
  type OpenPulls,
} from '@spark-outpost/contracts';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { apiFor } from '../../places/place-queries.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import type { PlaceConnection } from '../../places/place.ts';
import { prWatchesKey } from '../pull-request/pr-follow-up-api.ts';
import { workspaceKeys } from './use-chat-workspace.ts';

export const adoptKeys = {
  open: (projectId: string) => ['projects', projectId, 'pull-requests', 'open'] as const,
};

export function createAdoptApi({ request }: PlaceConnection) {
  return {
    open: (projectId: string): Promise<OpenPulls> =>
      request(openPullsSchema, `/projects/${projectId}/pull-requests/open`),
    adopt: (
      conversationId: string,
      body: { projectId: string; number: number; url?: string },
    ): Promise<AdoptPullResult> =>
      request(adoptPullResultSchema, `/conversations/${conversationId}/workspace/adopt`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
  };
}

export const adoptApi = apiFor(LOCAL_CONNECTION, createAdoptApi);

export function useAdoptPull(conversationId: string, projectId: string) {
  const queryClient = useQueryClient();
  const adoptApi = usePlaceApi(createAdoptApi);
  return useMutation({
    mutationFn: (pull: { number: number; url?: string }) =>
      adoptApi.adopt(conversationId, { projectId, ...pull }),
    onSuccess: async (result) => {
      queryClient.setQueryData(workspaceKeys.chat(conversationId), result.workspace);
      await queryClient.invalidateQueries({ queryKey: prWatchesKey(conversationId) });
    },
  });
}
