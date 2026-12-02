import './linked-tickets.css';
import type { TicketDetail, TicketRelation, TicketSourceId } from '@spark-outpost/contracts';
import { StatusBadge } from './StatusChip.tsx';

interface LinkedGroup {
  label: string;
  rows: TicketRelation[];
}

function linkedGroups(ticket: TicketDetail): LinkedGroup[] {
  const byRelation = new Map<string, TicketRelation[]>();
  for (const link of ticket.relations ?? []) {
    byRelation.set(link.relation, [...(byRelation.get(link.relation) ?? []), link]);
  }
  return [...byRelation].map(([relation, rows]) => ({
    label: relation.charAt(0).toUpperCase() + relation.slice(1),
    rows,
  }));
}

interface LinkedTicketsProps {
  ticket: TicketDetail;
  onOpen: (source: TicketSourceId, key: string) => void;
}

export function LinkedTickets({ ticket, onOpen }: LinkedTicketsProps) {
  const groups = linkedGroups(ticket);
  if (groups.length === 0) return null;
  return (
    <section className="tk-sec" aria-label="Linked">
      <h4>Linked</h4>
      {groups.map((group) => (
        <div key={group.label} className="tk-linked-group">
          <h5>{group.label}</h5>
          {group.rows.map((row) => (
            <button
              key={row.key}
              type="button"
              className="subt tk-linked-row"
              onClick={() => onOpen(ticket.source, row.key)}
            >
              <span className="tk-key">{row.key}</span>
              <span className="t">{row.title}</span>
              <StatusBadge status={row.status} name={row.statusName} />
            </button>
          ))}
        </div>
      ))}
    </section>
  );
}
