import type { TicketParentRef, TicketSourceId } from '@spark-outpost/contracts';

interface Groupable {
  ticket: { source: TicketSourceId; parentRef?: TicketParentRef | null | undefined };
}

export type ListItem<T> =
  | { kind: 'row'; entry: T; grouped: false }
  | { kind: 'parent'; source: TicketSourceId; parent: TicketParentRef; entries: T[] };

const parentId = (entry: Groupable) =>
  entry.ticket.parentRef ? `${entry.ticket.source}:${entry.ticket.parentRef.key}` : null;

export function groupByParent<T extends Groupable>(rows: readonly T[]): ListItem<T>[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const id = parentId(row);
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const groups = new Map<string, Extract<ListItem<T>, { kind: 'parent' }>>();
  const items: ListItem<T>[] = [];
  for (const row of rows) {
    const id = parentId(row);
    if (!id || (counts.get(id) ?? 0) < 2) {
      items.push({ kind: 'row', entry: row, grouped: false });
      continue;
    }
    const group = groups.get(id);
    if (group) {
      group.entries.push(row);
      continue;
    }
    const created = {
      kind: 'parent' as const,
      source: row.ticket.source,
      parent: row.ticket.parentRef!,
      entries: [row],
    };
    groups.set(id, created);
    items.push(created);
  }
  return items;
}
