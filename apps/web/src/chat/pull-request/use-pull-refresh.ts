import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { PrWatch } from '@spark-outpost/contracts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { createPrFollowUpApi, prWatchesKey } from './pr-follow-up-api.ts';
import { NO_ANSWER_LINE, refreshProblemLine } from './pull-request-model.ts';

export interface PullRefresh {
  busy: boolean;
  problem: string | null;
  refresh(): void;
}

export function usePullRefresh(watch: Pick<PrWatch, 'id' | 'conversationId'>): PullRefresh {
  const queryClient = useQueryClient();
  const { conversationId, id } = watch;
  const prFollowUp = usePlaceApi(createPrFollowUpApi);
  const press = useMutation({
    mutationFn: () => prFollowUp.refreshOne(conversationId, id),
    onSuccess: async (result) => {
      await queryClient.cancelQueries({ queryKey: prWatchesKey(conversationId), exact: true });
      queryClient.setQueryData(prWatchesKey(conversationId), {
        watches: result.watches,
        threadWatches: result.threadWatches,
      });
    },
  });
  const answered = press.data?.problem ? refreshProblemLine(press.data.problem) : null;
  return {
    busy: press.isPending,
    problem: press.isPending ? null : press.isError ? NO_ANSWER_LINE : answered,
    refresh: () => {
      if (!press.isPending) press.mutate();
    },
  };
}
