import './chat-tickets.css';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDismiss } from '../../ui/use-dismiss.ts';
import { useMenuPosition, MENU_MAX_HEIGHT } from '../../ui/use-menu-position.ts';
import { ticketSourceNames, type ChatTicket } from '@spark-outpost/contracts';
import { CloseIcon } from '../../tasks/TaskIcons.tsx';
import { Glyph } from '../../tickets/ticket-icons.tsx';
import { requestTicket } from '../../tickets/ticket-request.ts';
import type { ChatTicketsState } from './use-chat-tickets.ts';

function TicketChip({ ticket, chat }: { ticket: ChatTicket; chat: ChatTicketsState }) {
  const source = ticketSourceNames[ticket.source];
  return (
    <span className="chat-ticket" role="group" aria-label={`Linked ticket ${ticket.key}`}>
      <button
        type="button"
        className="chat-ticket-open"
        title={`${source} · ${ticket.key}: ${ticket.title} · ${ticket.statusName}`}
        onClick={() => requestTicket(ticket)}
      >
        <Glyph name="ticket" size={13} />
        <span className="chat-ticket-key">{ticket.key}</span>
        <span className="chat-ticket-title">· {ticket.title}</span>
        <span className="sr-only">, open in Tickets</span>
      </button>
      <button
        type="button"
        className="icon-btn chat-ticket-unlink"
        aria-label={`Unlink ${ticket.key} from this chat`}
        title="Unlink"
        disabled={chat.busy}
        onClick={() => chat.unlink(ticket)}
      >
        <CloseIcon />
      </button>
    </span>
  );
}

function LinkedTickets({ chat }: { chat: ChatTicketsState }) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const position = useMenuPosition({ open, anchorRef, panelRef, wantedHeight: MENU_MAX_HEIGHT });
  useDismiss({
    open,
    panelRef,
    anchor: () => anchorRef.current,
    focusBack: () => anchorRef.current,
    onClose: () => setOpen(false),
  });
  useEffect(() => {
    if (open) panelRef.current?.querySelector('button')?.focus();
  }, [open]);
  const count = chat.linked.length;
  const label = count === 1 ? '1 linked ticket' : count + ' linked tickets';
  return (
    <>
      <button
        type="button"
        ref={anchorRef}
        className="linked-ticket-count"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Glyph name="ticket" size={16} />
        {count}
      </button>
      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="linked-ticket-list"
            role="dialog"
            aria-label="Linked tickets"
            style={position}
          >
            <strong>Linked tickets</strong>
            {chat.linked.map((ticket) => (
              <div className="linked-ticket-row" key={ticket.source + ':' + ticket.key}>
                <button
                  type="button"
                  className="linked-ticket-detail"
                  onClick={() => {
                    setOpen(false);
                    requestTicket(ticket);
                  }}
                >
                  <span className="chat-ticket-key">{ticket.key}</span>
                  <span>{ticket.title}</span>
                  <small>
                    {ticketSourceNames[ticket.source]} · {ticket.statusName}
                  </small>
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={chat.busy}
                  title="Unlink"
                  aria-label={`Unlink ${ticket.key} from this chat`}
                  onClick={() => {
                    setOpen(false);
                    anchorRef.current?.focus();
                    chat.unlink(ticket);
                  }}
                >
                  <CloseIcon />
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

export function ChatTicketChips({ chat }: { chat: ChatTicketsState }) {
  const [first] = chat.linked;
  if (!first) return null;
  return (
    <>
      {chat.linked.length === 1 && <TicketChip ticket={first} chat={chat} />}
      <LinkedTickets chat={chat} />
    </>
  );
}
