import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SparkMemoryView } from '@spark-outpost/contracts';
import { createMemoryApi, sparkMemoryKey } from '../memory/memory-api.ts';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';

export function useSparkMemoryShown(): boolean {
  const { remote, session } = usePaneRemote();
  return session !== undefined && !remote;
}

export function useSparkMemory(sparkId: string, enabled = true) {
  const memoryApi = usePlaceApi(createMemoryApi);
  return useQuery({
    queryKey: sparkMemoryKey(sparkId),
    queryFn: () => memoryApi.view(sparkId),
    enabled,
  });
}

export function useKeepSparkMemory(sparkId: string): (view: SparkMemoryView) => void {
  const queryClient = useQueryClient();
  return (view) => queryClient.setQueryData(sparkMemoryKey(sparkId), view);
}
