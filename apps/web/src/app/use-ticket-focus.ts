import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ticketKeys } from '../tickets/tickets-api.ts';
import { useTicketRequests } from '../tickets/ticket-request.ts';
import type { AppView } from './Destinations.tsx';

export function useTicketFocus(
  setView: (next: AppView) => void,
): [string | null, (itemId: string | null) => void] {
  const queryClient = useQueryClient();
  const [ticketFocus, setTicketFocus] = useState<string | null>(null);
  const openTicket = useCallback(
    (itemId: string) => {
      void queryClient.invalidateQueries({ queryKey: ticketKeys.all });
      setTicketFocus(itemId);
      setView('tickets');
    },
    [setView, queryClient],
  );
  useTicketRequests(openTicket);
  return [ticketFocus, setTicketFocus];
}
