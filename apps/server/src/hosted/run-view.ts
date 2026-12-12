import {
  HOSTED_STEPS_SHOWN,
  isTerminalRunStatus,
  type ActivityStep,
  type Approval,
  type ConversationDetail,
  type HostedCard,
  threadPullStateSchema,
  type HostedEntry,
  type HostedPull,
  type HostedRunView,
} from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { primaryChatWorktree } from '../persistence/chat-worktrees.ts';
import { getConversationDetail } from '../persistence/conversations.ts';
import { SparkRunNotFoundError } from '../spark-run/listed-chat.ts';
import { statusOf } from '../spark-run/run-view.ts';
import { cardRefusal } from '../spark-mcp/actions/ask-spark-limits.ts';
import type { ChatAccess } from './run-access.ts';
import { publishChoiceOf } from './publish/publish-choice.ts';
import { publishEntryOf, safePull } from './publish/publish-view.ts';
import { publishesOf, type HostedPublishRow } from './publish/publish-record.ts';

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

type Asker = { kind: 'local' } | { kind: 'hosted'; userId: string };
type AskedBy = 'you' | 'starter' | 'other';

async function askersOf(db: Db, runIds: readonly string[]): Promise<Map<string, Asker>> {
  if (runIds.length === 0) return new Map();
  const { rows } = await db.query<{ run_id: string; kind: string; user_id: string | null }>(
    `SELECT run_id, payload->'by'->>'kind' AS kind, payload->'by'->>'userId' AS user_id
     FROM run_protocol_log
     WHERE run_id = ANY($1::uuid[]) AND method = 'spark/hosted_run'
       AND payload->>'action' IN ('hosted_start', 'hosted_message')
     ORDER BY seq`,
    [runIds],
  );
  const askers = new Map<string, Asker>();
  for (const row of rows) {
    if (askers.has(row.run_id)) continue;
    if (row.kind === 'local') askers.set(row.run_id, { kind: 'local' });
    else if (row.user_id) askers.set(row.run_id, { kind: 'hosted', userId: row.user_id });
  }
  return askers;
}

function askedBy(asker: Asker | undefined, chat: ChatAccess): AskedBy | null {
  if (!asker) return null;
  if (asker.kind === 'local') return chat.viewerId === null ? 'you' : 'other';
  if (asker.userId === chat.viewerId) return 'you';
  return asker.userId === chat.ownerId ? 'starter' : 'other';
}

function entriesOf(
  detail: ConversationDetail,
  chat: ChatAccess,
  askers: ReadonlyMap<string, Asker>,
  publishes: readonly HostedPublishRow[],
): HostedEntry[] {
  const runOfMessage = new Map(
    detail.runs.flatMap((run) => (run.userMessageId ? [[run.userMessageId, run.id]] : [])),
  );
  const published = new Map(publishes.map((row) => [row.runId, row]));
  const runEnded = new Map(detail.runs.map((run) => [run.id, isTerminalRunStatus(run.status)]));
  const entries: HostedEntry[] = [];
  let openRun: string | null = null;
  const closeRun = () => {
    const row = openRun ? published.get(openRun) : undefined;
    if (row) entries.push(publishEntryOf(row, runEnded.get(row.runId) ?? false));
    openRun = null;
  };
  for (const message of detail.messages) {
    const runId = message.role === 'user' ? runOfMessage.get(message.id) : undefined;
    if (message.role === 'user') closeRun();
    if (runId) openRun = runId;
    entries.push({
      kind: 'message',
      id: message.id,
      role: message.role,
      askedBy: runId ? askedBy(askers.get(runId), chat) : null,
      text: message.content,
      at: message.createdAt,
    });
    const steps = runId ? stepsEntry(runId, detail.activity[runId] ?? []) : null;
    if (steps) entries.push(steps);
  }
  closeRun();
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

export function latestPull(publishes: readonly HostedPublishRow[]): HostedPull | null {
  for (const row of [...publishes].reverse()) {
    const pull = safePull(row);
    if (!pull) continue;
    const state = threadPullStateSchema.safeParse(row.pullState).data ?? 'open';
    return { ...pull, state };
  }
  return null;
}

async function branchOf(
  db: Db,
  chatId: string,
  publishes: readonly HostedPublishRow[],
): Promise<string | null> {
  const published = publishes.findLast((row) => row.branch !== null)?.branch;
  if (published) return published;
  const worktree = await primaryChatWorktree(db, chatId);
  return worktree?.ownsBranch ? worktree.branch : null;
}

export async function hostedRunView(db: Db, chat: ChatAccess): Promise<HostedRunView> {
  const detail = await getConversationDetail(db, chat.id);
  if (!detail) throw new SparkRunNotFoundError('Run not found.');
  const topLevel = detail.runs.filter((run) => !run.parentRunId);
  const active = topLevel.filter((run) => !isTerminalRunStatus(run.status));
  const latest = active.at(-1) ?? topLevel.at(-1) ?? null;
  const working = active.length > 0;
  const cards = cardsOf(detail, chat);
  const publishes = await publishesOf(db, chat.id);
  const pull = latestPull(publishes);
  const askers = await askersOf(
    db,
    topLevel.map((run) => run.id),
  );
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
      pullState: pull?.state ?? null,
      keptChanges: false,
    }),
    working,
    publish: await publishChoiceOf(db, chat.id),
    branch: await branchOf(db, chat.id, publishes),
    pull,
    entries: entriesOf(detail, chat, askers, publishes),
    cards,
  };
}
