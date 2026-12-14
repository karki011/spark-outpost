import { chatTickets } from '../persistence/chat-tickets.ts';
import type { Queryable } from '../persistence/db.ts';
import { recordObservation } from '../persistence/observations.ts';
import type { TurnWorkflowRun } from './run-records.ts';
import type { StepTicket } from './step-prompt.ts';

const TICKETS_SHOWN = 5;

export const HANDOFF_TICKETS_READ = 'private work data (tickets linked to this chat)';

export interface HandoffTicketsAsk {
  db: Queryable;
  turnRunId: string;
  turn: TurnWorkflowRun;
  conversationId: string;
}

export async function handoffTickets(ask: HandoffTicketsAsk): Promise<StepTicket[]> {
  const { db, turn } = ask;
  if (turn.run.source !== 'assistant') return [];
  const tickets = await chatTickets(db, ask.conversationId).catch(() => ({ linked: [] }));
  const shown = tickets.linked.slice(0, TICKETS_SHOWN);
  if (shown.length === 0) return [];
  await recordObservation(db, ask.turnRunId, {
    source: 'private_data',
    label: HANDOFF_TICKETS_READ,
  });
  return shown.map(({ key, title, url }) => ({ key, title, url }));
}
