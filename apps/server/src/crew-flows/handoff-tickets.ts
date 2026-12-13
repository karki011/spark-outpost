import { chatTickets } from '../persistence/chat-tickets.ts';
import type { Queryable } from '../persistence/db.ts';
import type { TurnWorkflowRun } from './run-records.ts';
import type { StepTicket } from './step-prompt.ts';

const TICKETS_SHOWN = 5;

export async function handoffTickets(
  db: Queryable,
  turn: TurnWorkflowRun,
  conversationId: string,
): Promise<StepTicket[]> {
  if (turn.run.source !== 'assistant') return [];
  const tickets = await chatTickets(db, conversationId).catch(() => ({ linked: [] }));
  return tickets.linked.slice(0, TICKETS_SHOWN).map(({ key, title, url }) => ({ key, title, url }));
}
