import { apiFor, connectionOf } from '../places/place-queries.ts';
import { createTicketsApi, ticketKeys } from '../tickets/tickets-api.ts';
import { lookedUpAnswer, ticketStatusAnswer, type InstantAnswer } from './answers.ts';
import type { QueryClient } from '@tanstack/react-query';
import type { TicketSourceId } from '@spark-outpost/contracts';
import { resolveTicketSource, type TicketRef, type SpeechLists } from './commands.ts';
export function speechTickets(queryClient: QueryClient, sources: SpeechLists['sources']) {
  const ticketsApi = apiFor(connectionOf(queryClient), createTicketsApi);
  const resolve = (ticket: TicketRef) =>
    resolveTicketSource(ticket, sources, async (source, key) => {
      await queryClient.fetchQuery({
        queryKey: ticketKeys.view(source as TicketSourceId, key),
        queryFn: () => ticketsApi.view(source as TicketSourceId, key),
      });
      return true;
    });

  const answerTicket = async (ticket: TicketRef): Promise<InstantAnswer> => {
    const ref = await resolve(ticket);
    if (ref.source === null)
      return { text: `${ref.key} isn’t in a connected ticket tracker.`, chats: [] };
    const cached = queryClient
      .getQueryData<{ tickets: { key: string }[] }>(ticketKeys.inbox)
      ?.tickets.find((ticket) => ticket.key === ref.key);
    if (cached) return ticketStatusAnswer(cached as Parameters<typeof ticketStatusAnswer>[0]);
    try {
      const source = ref.source as TicketSourceId;
      const view = await queryClient.fetchQuery({
        queryKey: ticketKeys.view(source, ref.key),
        queryFn: () => ticketsApi.view(source, ref.key),
      });
      return lookedUpAnswer(ref, view.ticket.title, view.ticket.statusName);
    } catch {
      return { text: `Spark couldn’t find ${ref.key}.`, chats: [] };
    }
  };

  return { resolve, answerTicket };
}
