import type { QueryClient } from '@tanstack/react-query';
import { DEPLOYMENT_META_NAME } from '@spark-outpost/contracts';
import { sparkRunKeys } from '../spark-run/spark-run-api.ts';
import { hostedKeys } from './hosted-api.ts';

const REFRESH_MS = 15_000;

export function isHostedPage(): boolean {
  const meta = document.querySelector(`meta[name="${DEPLOYMENT_META_NAME}"]`);
  return meta?.getAttribute('content') === 'hosted';
}

function whileFocused(): number | false {
  return document.hasFocus() ? REFRESH_MS : false;
}

export function configureHostedQueries(client: QueryClient): void {
  const polling = { staleTime: REFRESH_MS, refetchInterval: whileFocused };
  client.setQueryDefaults(sparkRunKeys.all, polling);
  client.setQueryDefaults(hostedKeys.me, polling);
}
