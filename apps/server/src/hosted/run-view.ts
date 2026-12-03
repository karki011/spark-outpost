import {
  HOSTED_STEPS_SHOWN,
  isTerminalRunStatus,
  type ActivityStep,
  type Approval,
  type ConversationDetail,
  type HostedCard,
  type HostedEntry,
  type HostedRunView,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { getConversationDetail } from '../persistence/conversations.ts';
import { SparkRunNotFoundError } from '../spark-run/listed-chat.ts';
import { statusOf } from '../spark-run/run-view.ts';
import { cardRefusal } from '../spark-mcp/actions/ask-spark-limits.ts';
import type { ChatAccess } from './run-access.ts';

export const CARD_STAYS = 'This card can’t be answered here yet. Answer it in Spark Outpost.';
const DETAIL_MAX = 500;

function stepsEntry(runId: string, steps: readonly ActivityStep[]): HostedEntry | null {
  if (steps.length === 0) return null;
  const shown = steps.slice(-HOSTED_STEPS_SHOWN);
  return {
    kind: 'steps',
    id: `steps-${runId}`,
    steps: shown.map((step) => ({ name: step.name, done: step.done })),
    more: steps.length - shown.length,
  };
}

function entriesOf(detail: ConversationDetail): HostedEntry[] {
  const runOfMessage = new Map(
    detail.runs.flatMap((run) => (run.userMessageId ? [[run.userMessageId, run.id]] : [])),
  );
  const entries: HostedEntry[] = [];
  for (const message of detail.messages) {
    entries.push({
      kind: 'message',
      id: message.id,
      role: message.role,
      text: message.content,
      at: message.createdAt,
    });
    const runId = message.role === 'user' ? runOfMessage.get(message.id) : undefined;
    const steps = runId ? stepsEntry(runId, detail.activity[runId] ?? []) : null;
    if (steps) entries.push(steps);
  }
  return entries;
}

export function answerableCard(approval: Approval, chat: ChatAccess): boolean {
  return cardRefusal(approval, { id: chat.id, title: chat.title, terminal: false }, null) === null;
}

function cardDetail(approval: Approval): string | null {
  const text = approval.payload.command ?? approval.payload.paths.join(', ');
  return text ? text.slice(0, DETAIL_MAX) : null;
}

function cardsOf(detail: ConversationDetail, chat: ChatAccess): HostedCard[] {
  return detail.approvals
    .filter((approval) => approval.status === 'pending')
    .map((approval) => {
      const answerable = answerableCard(approval, chat);
      return {
        id: approval.id,
        title: approval.title,
        detail: cardDetail(approval),
        answerable: answerable && chat.canAct,
        reason: answerable ? null : CARD_STAYS,
      };
    });
}

export async function hostedRunView(db: Queryable, chat: ChatAccess): Promise<HostedRunView> {
  const detail = await getConversationDetail(db, chat.id);
  if (!detail) throw new SparkRunNotFoundError('Run not found.');
  const topLevel = detail.runs.filter((run) => !run.parentRunId);
  const active = topLevel.filter((run) => !isTerminalRunStatus(run.status));
  const latest = active.at(-1) ?? topLevel.at(-1) ?? null;
  const working = active.length > 0;
  const cards = cardsOf(detail, chat);
  return {
    id: chat.id,
    title: detail.conversation.title,
    owner: chat.owner,
    canAct: chat.canAct,
    startedByYou: chat.startedByYou,
    status: statusOf(latest?.status ?? null, {
      started: latest !== null,
      archived: detail.conversation.archivedAt !== null,
      needsInput: cards.length > 0,
      taskQueued: false,
      pullState: null,
      keptChanges: false,
    }),
    working,
    entries: entriesOf(detail),
    cards,
  };
}
