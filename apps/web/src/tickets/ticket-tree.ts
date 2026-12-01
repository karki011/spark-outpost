import type { TicketDetail, TicketSubtask } from '@spark-outpost/contracts';

export interface TreeLevel {
  item: TicketSubtask;
  children: TicketSubtask[];
  childrenMore: boolean;
  pathChild: string | null;
}

function asItem(ticket: TicketDetail): TicketSubtask {
  return {
    key: ticket.key,
    title: ticket.title,
    status: ticket.status,
    statusName: ticket.statusName,
    url: ticket.url,
    ...(ticket.type ? { type: ticket.type } : {}),
  };
}

export function treeLevels(chain: TicketDetail[], current: TicketDetail): TreeLevel[] {
  const levels = [...chain, current];
  return levels.map((ticket, index) => {
    const next = levels[index + 1];
    const listed = ticket.subtasks.some((child) => child.key === next?.key);
    const children = next && !listed ? [...ticket.subtasks, asItem(next)] : ticket.subtasks;
    return {
      item: asItem(ticket),
      children,
      childrenMore: ticket.subtasksMore === true,
      pathChild: next?.key ?? null,
    };
  });
}

export function doneCount(level: Pick<TreeLevel, 'children' | 'childrenMore'>): string | null {
  if (level.children.length === 0) return null;
  const done = level.children.filter((child) => child.status === 'done').length;
  const total = `${level.children.length}${level.childrenMore ? '+' : ''}`;
  return `${done} of ${total} done`;
}
