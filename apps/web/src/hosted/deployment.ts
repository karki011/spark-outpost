import type { QueryClient } from '@tanstack/react-query';
import { DEPLOYMENT_META_NAME } from '@spark-outpost/contracts';
import { sparkRunKeys } from '../spark-run/spark-run-api.ts';

const REFRESH_MS = 15_000;

export function isHostedPage(): boolean {
  const meta = document.querySelector(`meta[name="${DEPLOYMENT_META_NAME}"]`);
  return meta?.getAttribute('content') === 'hosted';
}

export function configureHostedQueries(client: QueryClient): void {
  client.setQueryDefaults(sparkRunKeys.all, {
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
  });
}
