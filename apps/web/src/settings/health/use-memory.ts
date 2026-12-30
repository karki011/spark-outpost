import { useQuery } from '@tanstack/react-query';
import { appMemorySchema } from '@spark-outpost/contracts';
import { queryKeys, useApi } from '../../api/client.ts';
import { sparkDesktop } from '../../desktop/desktop-bridge.ts';
import { usePageHidden } from '../../ui/use-page-hidden.ts';
import { memoryLine } from './memory-line.ts';

const MEMORY_POLL_MS = 30_000;

async function appMemory(): Promise<number | null> {
  const reported = await sparkDesktop()?.help?.memory?.();
  const parsed = appMemorySchema.safeParse(reported);
  return parsed.success ? parsed.data : null;
}

export function useMemoryLine(): string | null {
  const api = useApi();
  const refetchInterval = usePageHidden() ? false : MEMORY_POLL_MS;
  const server = useQuery({
    queryKey: queryKeys.serverMemory,
    queryFn: api.serverMemory,
    refetchInterval,
  });
  const app = useQuery({ queryKey: queryKeys.appMemory, queryFn: appMemory, refetchInterval });
  if (server.data === undefined || app.data === undefined) return null;
  return memoryLine({ app: app.data, server: server.data });
}
