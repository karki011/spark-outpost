import { useQuery } from '@tanstack/react-query';
import type { HostedSpark } from '@spark-outpost/contracts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import { createHostedSparksApi, hostedSparkKeys } from './hosted-sparks-api.ts';

const hostedSparksApi = apiFor(LOCAL_CONNECTION, createHostedSparksApi);

const WAITING_POLL_MS = 1500;
const NO_SPARKS: readonly HostedSpark[] = [];

export function useHostedSparks() {
  const phone = useRemoteClient();
  const query = useQuery({
    queryKey: hostedSparkKeys.list,
    queryFn: hostedSparksApi.list,
    enabled: !phone.remote,
    refetchInterval: (state) =>
      state.state.data?.connections.some((spark) => spark.signIn.status === 'waiting')
        ? WAITING_POLL_MS
        : false,
  });
  return { query, sparks: query.data?.connections ?? NO_SPARKS };
}

export function useHostedSparkOptions(id: string | null, enabled = true) {
  return useQuery({
    queryKey: hostedSparkKeys.options(id ?? ''),
    queryFn: () => hostedSparksApi.options(id!),
    enabled: id !== null && enabled,
    retry: false,
    staleTime: 60_000,
  });
}
