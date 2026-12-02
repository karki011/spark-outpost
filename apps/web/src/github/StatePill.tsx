import { Glyph } from '../tickets/ticket-icons.tsx';
import { Highlight } from './Highlight.tsx';

export function NewCommitsPill() {
  return (
    <span className="gh-pill fresh">
      <Glyph name="redo" size={12} />
      New commits
    </span>
  );
}

export function TicketChip({
  ticketKey,
  terms = [],
}: {
  ticketKey: string;
  terms?: readonly string[];
}) {
  return (
    <span className="gh-chip">
      <Highlight text={ticketKey} terms={terms} />
    </span>
  );
}
