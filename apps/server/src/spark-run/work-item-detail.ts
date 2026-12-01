import type {
  SparkRun,
  SparkRunTokens,
  SparkRunTotals,
  WorkHistoryEntry,
  WorkItem,
  WorkItemDetail,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { trackedCards } from './board.ts';
import { SparkRunNotFoundError } from './listed-chat.ts';
import { runsOfChat } from './run-list.ts';
import { workItemEvents, type WorkEventRow } from './work-items.ts';

function sumOf(values: (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length === 0 ? null : known.reduce((total, value) => total + value, 0);
}

function tokenTotals(runs: SparkRun[]): SparkRunTokens {
  const of = (key: keyof SparkRunTokens) => sumOf(runs.map((run) => run.measures.tokens[key]));
  return {
    input: of('input'),
    output: of('output'),
    cachedRead: of('cachedRead'),
    cachedWrite: of('cachedWrite'),
    thought: of('thought'),
    total: of('total'),
    subagent: of('subagent'),
  };
}

export function runTotals(runs: SparkRun[]): SparkRunTotals {
  const measures = runs.map((run) => run.measures);
  return {
    runs: runs.length,
    queuedMs: sumOf(measures.map((measure) => measure.queuedMs)),
    workingMs: sumOf(measures.map((measure) => measure.workingMs)),
    tokens: tokenTotals(runs),
    costUsd: sumOf(measures.map((measure) => measure.costUsd)),
    toolCalls: sumOf(measures.map((measure) => measure.toolCalls)),
    cardsAsked: sumOf(measures.map((measure) => measure.cardsAsked)) ?? 0,
    cardWaitMs: sumOf(measures.map((measure) => measure.cardWaitMs)) ?? 0,
    filesChanged: sumOf(measures.map((measure) => measure.filesChanged)),
    pullRequestsOpened: measures.filter((measure) => measure.openedPullRequest).length,
  };
}

function runEntries(run: SparkRun): WorkHistoryEntry[] {
  const entries: WorkHistoryEntry[] = [];
  if (run.startedAt) entries.push({ kind: 'run_started', at: run.startedAt, runId: run.id });
  if (run.finishedAt) {
    entries.push({ kind: 'run_finished', at: run.finishedAt, runId: run.id, status: run.status });
  }
  return entries;
}

export function mergeHistory(events: WorkEventRow[], runs: SparkRun[]): WorkHistoryEntry[] {
  const fromEvents: WorkHistoryEntry[] = events.map((event) => ({
    kind: 'work_event',
    at: event.created_at.toISOString(),
    event: event.kind,
    cause: event.cause,
  }));
  return [...fromEvents, ...runs.flatMap(runEntries)].sort((a, b) =>
    a.at < b.at ? -1 : a.at > b.at ? 1 : 0,
  );
}

export async function workItemDetail(
  db: Queryable,
  workspaceId: string,
  id: string,
): Promise<WorkItemDetail> {
  const [card] = await trackedCards(db, workspaceId, 'wi.id = $2', [id]);
  if (!card) throw new SparkRunNotFoundError('Work item not found.');
  const runs = await runsOfChat(db, card.chat.conversationId);
  const events = await workItemEvents(db, id);
  return {
    workItem: card.workItem,
    chat: card.chat,
    totals: runTotals(runs),
    history: mergeHistory(events, runs),
  };
}

export async function workItemById(
  db: Queryable,
  workspaceId: string,
  id: string,
): Promise<WorkItem> {
  const [card] = await trackedCards(db, workspaceId, 'wi.id = $2', [id]);
  if (!card) throw new SparkRunNotFoundError('Work item not found.');
  return card.workItem;
}
