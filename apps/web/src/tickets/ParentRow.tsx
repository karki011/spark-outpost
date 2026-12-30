import { useQuery } from '@tanstack/react-query';
import type { TicketParentRef, TicketSourceId } from '@spark-outpost/contracts';
import { ChevronIcon } from '../ui/icons.tsx';
import { doneCount } from './ticket-tree.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { ticketKeys, createTicketsApi } from './tickets-api.ts';

interface ParentRowProps {
  source: TicketSourceId;
  parent: TicketParentRef;
  open: boolean;
  onToggle: () => void;
  onOpen: (source: TicketSourceId, key: string) => void;
}

export function ParentRow({ source, parent, open, onToggle, onOpen }: ParentRowProps) {
  const ticketsApi = usePlaceApi(createTicketsApi);
  const cached = useQuery({
    queryKey: ticketKeys.view(source, parent.key),
    queryFn: () => ticketsApi.view(source, parent.key),
    enabled: false,
  });
  const ticket = cached.data?.ticket;
  const count = ticket
    ? doneCount({
        children: ticket.subtasks,
        childrenMore: ticket.subtasksMore === true,
      })
    : null;
  return (
    <li className="tk-prow">
      <button
        type="button"
        className="icon-btn tk-prow-fold"
        aria-expanded={open}
        aria-label={`${open ? 'Hide' : 'Show'} your tickets under ${parent.key}`}
        onClick={onToggle}
      >
        <ChevronIcon />
      </button>
      <button
        type="button"
        className="tk-prow-open"
        aria-label={`Open ${parent.key} ${parent.title}`}
        onClick={() => onOpen(source, parent.key)}
      >
        {ticket?.type && <span className="tk-prow-type">{ticket.type}</span>}
        <span className="tk-key">{parent.key}</span>
        <span className="tk-prow-title">{parent.title}</span>
      </button>
      {count && <span className="tk-prow-count">{count}</span>}
    </li>
  );
}
