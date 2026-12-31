import './ticket-comment.css';
import { useState } from 'react';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ticketStatusLabels,
  ticketStatusSchema,
  type TicketSourceId,
  type TicketStatus,
} from '@spark-outpost/contracts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { Glyph } from './ticket-icons.tsx';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { refreshTicket, createTicketsApi } from './tickets-api.ts';

interface MoveMenuProps {
  source: TicketSourceId;
  ticketKey: string;
  current: TicketStatus;
  sourceName: string;
}

const movesInFlight = new Set<string>();

export function useMoveTicket(source: TicketSourceId, ticketKey: string, sourceName: string) {
  const ticketsApi = usePlaceApi(createTicketsApi);
  const queryClient = useQueryClient();
  const [note, setNote] = useState<string | null>(null);
  const mutationKey = ['ticket-move', source, ticketKey];
  const flightKey = `${source}:${ticketKey}`;
  const moving = useIsMutating({ mutationKey }) > 0;
  const mutation = useMutation({
    mutationKey,
    mutationFn: (status: TicketStatus) => ticketsApi.transition(source, ticketKey, status),
    onSuccess: async (sync) => {
      setNote(
        sync.outcome === 'succeeded'
          ? null
          : (sync.message ?? `Couldn't move ${ticketKey} in ${sourceName}.`),
      );
      if (sync.outcome === 'succeeded') await refreshTicket(queryClient, source, ticketKey);
    },
    onSettled: () => {
      movesInFlight.delete(flightKey);
    },
  });
  return {
    pending: moving,
    problem: mutation.isError ? mutation.error.message : note,
    move: (status: TicketStatus) => {
      if (movesInFlight.has(flightKey)) return;
      movesInFlight.add(flightKey);
      setNote(null);
      mutation.mutate(status);
    },
  };
}

export function MoveProblem({ problem }: { problem: string | null }) {
  if (!problem) return null;
  return (
    <div className="sync fail" role="alert">
      <Glyph name="warn" />
      <span>{problem}</span>
    </div>
  );
}

export function MoveMenu({ source, ticketKey, current, sourceName }: MoveMenuProps) {
  const moving = useMoveTicket(source, ticketKey, sourceName);
  const choices = ticketStatusSchema.options
    .filter((status) => status !== current)
    .map((status) => ({ id: status, label: ticketStatusLabels[status] }));
  return (
    <>
      <div className="tk-move">
        <ChoicePicker
          label={`Move ${ticketKey} in ${sourceName}`}
          choices={choices}
          value=""
          placeholder={moving.pending ? 'Moving…' : 'Move to…'}
          disabled={moving.pending}
          onChange={(id) => moving.move(ticketStatusSchema.parse(id))}
        />
      </div>
      <MoveProblem problem={moving.problem} />
    </>
  );
}
