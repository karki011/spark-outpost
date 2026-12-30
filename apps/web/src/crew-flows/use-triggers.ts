import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkflowTriggers } from '@spark-outpost/contracts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { teammateKeys } from '../teammates/teammates-api.ts';
import { createTriggersApi, triggerKeys } from './triggers-api.ts';

const EVENTS_REFRESH_MS = 30_000;

export function useWorkflowTriggersList() {
  const triggersApi = usePlaceApi(createTriggersApi);
  return useQuery({ queryKey: triggerKeys.all, queryFn: triggersApi.list });
}

export function useWorkflowTriggers(id: string, enabled: boolean) {
  const triggersApi = usePlaceApi(createTriggersApi);
  return useQuery({
    queryKey: triggerKeys.one(id),
    queryFn: () => triggersApi.get(id),
    refetchInterval: EVENTS_REFRESH_MS,
    enabled,
  });
}

export function useSaveTriggers(id: string) {
  const client = useQueryClient();
  const triggersApi = usePlaceApi(createTriggersApi);
  return useMutation({
    mutationFn: (triggers: WorkflowTriggers) => triggersApi.save(id, triggers),
    onSuccess: async (view) => {
      client.setQueryData(triggerKeys.one(id), view);
      await Promise.all([
        client.invalidateQueries({ queryKey: triggerKeys.all, exact: true }),
        client.invalidateQueries({ queryKey: teammateKeys.all }),
      ]);
    },
  });
}

export function useReleaseHold(id: string) {
  const client = useQueryClient();
  const triggersApi = usePlaceApi(createTriggersApi);
  return useMutation({
    mutationFn: (holdId: string) => triggersApi.release(holdId),
    onSuccess: () => client.invalidateQueries({ queryKey: triggerKeys.one(id) }),
  });
}
