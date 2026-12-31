import { useQueries, useQueryClient } from '@tanstack/react-query';
import type { TicketDetail, TicketSourceId, TicketView } from '@spark-outpost/contracts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { ticketKeys, createTicketsApi } from './tickets-api.ts';

export interface Ancestors {
  chain: TicketDetail[];
  loading: boolean;
  failed: boolean;
}

export function ancestorKeys(
  start: TicketDetail,
  cached: (key: string) => TicketDetail | undefined,
): string[] {
  const keys: string[] = [];
  const seen = new Set([start.key]);
  let next = start.parent?.key;
  while (next && !seen.has(next)) {
    keys.push(next);
    seen.add(next);
    next = cached(next)?.parent?.key;
  }
  return keys;
}

export function useAncestors(source: TicketSourceId, ticket: TicketDetail | undefined): Ancestors {
  const ticketsApi = usePlaceApi(createTicketsApi);
  const client = useQueryClient();
  const cached = (key: string) =>
    client.getQueryData<TicketView>(ticketKeys.view(source, key))?.ticket;
  const keys = ticket ? ancestorKeys(ticket, cached) : [];
  const results = useQueries({
    queries: keys.map((key) => ({
      queryKey: ticketKeys.view(source, key),
      queryFn: () => ticketsApi.view(source, key),
    })),
  });
  const chain = results.flatMap((result) => (result.data ? [result.data.ticket] : [])).reverse();
  return {
    chain,
    loading: results.some((result) => result.isPending),
    failed: results.some((result) => result.isError),
  };
}
