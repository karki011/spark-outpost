import {
  serviceNowTableNames,
  serviceNowTableSchema,
  ticketStatusLabels,
  type TicketStatus,
  type TicketSummary,
} from '@spark-outpost/contracts';

export interface DueCell {
  text: string;
  overdue: boolean;
  title: string;
}

const DAY = 24 * 60 * 60_000;
const DUE_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

function localDay(year: number, month: number, day: number): number {
  return new Date(year, month - 1, day).getTime();
}

export function dueCell(dueDate: string | null, now: number): DueCell | null {
  const parts = dueDate ? DUE_DATE.exec(dueDate) : null;
  if (!parts) return null;
  const due = localDay(Number(parts[1]), Number(parts[2]), Number(parts[3]));
  const today = new Date(now);
  const start = localDay(today.getFullYear(), today.getMonth() + 1, today.getDate());
  const days = Math.round((due - start) / DAY);
  const date = new Date(due);
  const title = date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const named: Record<number, string> = { [-1]: 'Yesterday', 0: 'Today', 1: 'Tomorrow' };
  const sameYear = date.getFullYear() === today.getFullYear();
  const text =
    named[days] ??
    date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
  return { text, overdue: days < 0, title: days < 0 ? `Overdue, due ${title}` : `Due ${title}` };
}

const NEXT: Partial<Record<TicketStatus, TicketStatus>> = {
  todo: 'in_progress',
  in_progress: 'in_review',
  in_review: 'done',
};

export function nextStatus(status: TicketStatus): { status: TicketStatus; label: string } | null {
  const next = NEXT[status];
  return next ? { status: next, label: ticketStatusLabels[next] } : null;
}

export function placeOf(ticket: Pick<TicketSummary, 'source' | 'project'>): string | null {
  if (ticket.source !== 'servicenow') return ticket.project;
  const table = serviceNowTableSchema.safeParse(ticket.project);
  return table.success ? serviceNowTableNames[table.data] : ticket.project;
}
