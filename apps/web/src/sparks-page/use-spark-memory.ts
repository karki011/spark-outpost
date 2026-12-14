import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SparkMemoryView } from '@spark-outpost/contracts';
import { memoryApi, sparkMemoryKey } from '../memory/memory-api.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';

export function useSparkMemoryShown(): boolean {
  const { remote, session } = useRemoteClient();
  return session !== undefined && !remote;
}

export function useSparkMemory(sparkId: string, enabled = true) {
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
