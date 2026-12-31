import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ticketSourceIdSchema, type TicketSourceId } from '@spark-outpost/contracts';
import type { DetailTicket } from './TicketDetail.tsx';
import { ticketId } from './ticket-model.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { ticketKeys, createTicketsApi } from './tickets-api.ts';

export function splitTicketId(id: string): { source: TicketSourceId; key: string } | null {
  const colon = id.indexOf(':');
  const source = ticketSourceIdSchema.safeParse(id.slice(0, colon));
  const key = id.slice(colon + 1);
  return colon > 0 && source.success && key ? { source: source.data, key } : null;
}

export function useTicketTrail(selectedId: string | null, select: (id: string | null) => void) {
  const [trail, setTrail] = useState<string[]>([]);
  const [focusPane, setFocusPane] = useState(false);
  return {
    backTo: trail.at(-1) ?? null,
    focusPane,
    open(source: TicketSourceId, key: string) {
      const next = ticketId({ source, key });
      if (next === selectedId) return;
      if (selectedId) setTrail((current) => [...current, selectedId]);
      setFocusPane(true);
      select(next);
    },
    back() {
      const previous = trail.at(-1) ?? null;
      setTrail((current) => current.slice(0, -1));
      setFocusPane(true);
      select(previous);
    },
    jump(id: string | null) {
      setTrail([]);
      setFocusPane(false);
      select(id);
    },
  };
}

export function useOutsideTicket(id: string | null) {
  const ticketsApi = usePlaceApi(createTicketsApi);
  const ref = id ? splitTicketId(id) : null;
  const view = useQuery({
    queryKey: ticketKeys.view(ref?.source ?? 'jira', ref?.key ?? ''),
    queryFn: () => ticketsApi.view(ref!.source, ref!.key),
    enabled: ref !== null,
  });
  const ticket: DetailTicket | null =
    ref && view.data ? { ...view.data.ticket, mine: view.data.mine ?? null, inbox: null } : null;
  return { ticket, loading: ref !== null && view.isPending, error: view.error };
}
