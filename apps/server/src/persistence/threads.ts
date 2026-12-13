import {
  AGENT_DEFAULT_MODEL,
  REPORTED_BLOCKER,
  THREADS_STARTED_ACTIVITY,
  heldReason,
  threadsStartSchema,
  threadReportSchema,
  threadStartedWithSchema,
  type ChatRef,
  type ConversationSummary,
  type ThreadPullRequest,
  type ThreadReport,
  type ThreadRow,
  type ThreadStartedWith,
  type ThreadsStart,
} from '@spark-outpost/contracts';
import { withChatBranches } from './chat-worktrees.ts';
import type { Queryable } from './db.ts';
import { toConversationSummary, type ConversationSummaryRow } from './rows.ts';
import { planOf } from './thread-plans.ts';
import { summaryQuery } from './summary-query.ts';
import { THREAD_REPORT } from './thread-facts.ts';

export class ThreadError extends Error {}

const PARENT_NOT_FOUND = 'That chat does not exist. It may have been deleted.';
export const THREAD_CANNOT_BE_PARENT = 'A thread cannot start threads.';
export const PARENT_CANNOT_BE_THREAD = 'A chat that has threads cannot become a thread.';
export const ALREADY_A_THREAD = 'That chat is already a thread.';

const TURN_FAILED = 'Its last turn failed.';
const TURN_STOPPED = 'Its last turn was stopped.';

export interface NewThread {
  conversationId: string;
  parentConversationId: string;
  task: string;
  stackedOn: string | null;
  startsAfter: readonly string[];
  startedWith: ThreadStartedWith;
  approvalId: string | null;
}

export interface StoredThread {
  conversationId: string;
  parentConversationId: string | null;
  parentTitle: string;
  position: number;
  task: string;
  stackedOn: string | null;
  startsAfter: string[];
  startedAt: Date | null;
  startedWith: ThreadStartedWith;
  taskAskId: string | null;
  report: ThreadReport | null;
  reportedAt: Date | null;
}

interface ThreadDbRow {
  conversation_id: string;
  parent_conversation_id: string | null;
  parent_title: string;
  position: number;
  task: string;
  stacked_on: string | null;
  starts_after: string[];
  started_at: Date | null;
  started_with: unknown;
  task_ask_id: string | null;
  report: unknown;
  reported_at: Date | null;
}

interface PullRow {
  conversation_id: string;
  number: number;
  url: string;
  pr_state: ThreadPullRequest['state'];
  checks: ThreadPullRequest['checks'];
}

const COLUMNS = `conversation_id, parent_conversation_id, parent_title, position, task, stacked_on,
  starts_after, started_at, started_with, task_ask_id, report, reported_at`;

function toStored(row: ThreadDbRow): StoredThread {
  return {
    conversationId: row.conversation_id,
    parentConversationId: row.parent_conversation_id,
    parentTitle: row.parent_title,
    position: row.position,
    task: row.task,
    stackedOn: row.stacked_on,
    startsAfter: row.starts_after,
    startedAt: row.started_at,
    startedWith: threadStartedWithSchema.parse(row.started_with),
    taskAskId: row.task_ask_id,
    report: threadReportSchema.safeParse(row.report).data ?? null,
    reportedAt: row.reported_at,
  };
}

export async function notifyThreadsChanged(
  db: Queryable,
  conversationId: string | null,
): Promise<void> {
  await db.query(`SELECT pg_notify('changes', $1)`, [
    JSON.stringify({ kind: 'threads_changed', conversationId, runId: null }),
  ]);
}

const IS_THREAD = 'SELECT 1 FROM threads WHERE conversation_id = $1';
const HAS_THREADS = 'SELECT 1 FROM threads WHERE parent_conversation_id = $1';

async function exists(client: Queryable, sql: string, id: string): Promise<boolean> {
  return ((await client.query(sql, [id])).rowCount ?? 0) > 0;
}

async function lockedParentTitle(client: Queryable, input: NewThread): Promise<string> {
  const { rows } = await client.query<{ id: string; title: string }>(
    'SELECT id, title FROM conversations WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
    [[input.parentConversationId, input.conversationId]],
  );
  const parent = rows.find((row) => row.id === input.parentConversationId);
  if (!parent) throw new ThreadError(PARENT_NOT_FOUND);
  return parent.title;
}

export async function insertThread(client: Queryable, input: NewThread): Promise<number> {
  const parentTitle = await lockedParentTitle(client, input);
  if (await exists(client, IS_THREAD, input.parentConversationId)) {
    throw new ThreadError(THREAD_CANNOT_BE_PARENT);
  }
  if (await exists(client, HAS_THREADS, input.conversationId)) {
    throw new ThreadError(PARENT_CANNOT_BE_THREAD);
  }
  const inserted = await client.query<{ position: number }>(
    `INSERT INTO threads (conversation_id, parent_conversation_id, parent_title, position, task,
       stacked_on, starts_after, started_with, approval_id)
     SELECT $1, $2, $3,
       (SELECT COALESCE(max(position) + 1, 0) FROM threads WHERE parent_conversation_id = $2),
       $4, $5, $6::uuid[], $7, $8
     ON CONFLICT (conversation_id) DO NOTHING
     RETURNING position`,
    [
      input.conversationId,
      input.parentConversationId,
      parentTitle,
      input.task,
      input.stackedOn,
      input.startsAfter,
      JSON.stringify(input.startedWith),
      input.approvalId,
    ],
  );
  const row = inserted.rows[0];
  if (!row) throw new ThreadError(ALREADY_A_THREAD);
  await notifyThreadsChanged(client, input.parentConversationId);
  return row.position;
}

export async function listThreads(
  db: Queryable,
  parentConversationId: string,
): Promise<StoredThread[]> {
  const { rows } = await db.query<ThreadDbRow>(
    `SELECT ${COLUMNS} FROM threads WHERE parent_conversation_id = $1
     ORDER BY position, created_at`,
    [parentConversationId],
  );
  return rows.map(toStored);
}

export async function getThread(
  db: Queryable,
  conversationId: string,
): Promise<StoredThread | null> {
  const { rows } = await db.query<ThreadDbRow>(
    `SELECT ${COLUMNS} FROM threads WHERE conversation_id = $1`,
    [conversationId],
  );
  return rows[0] ? toStored(rows[0]) : null;
}

async function changed(
  db: Queryable,
  update: string,
  values: readonly unknown[],
): Promise<boolean> {
  const { rows } = await db.query<{ parent_conversation_id: string | null }>(
    `${update} RETURNING parent_conversation_id`,
    [...values],
  );
  if (!rows[0]) return false;
  await notifyThreadsChanged(db, rows[0].parent_conversation_id);
  return true;
}

export async function markThreadStarted(
  db: Queryable,
  conversationId: string,
  taskAskId: string,
): Promise<boolean> {
  return changed(
    db,
    `UPDATE threads SET started_at = now(), task_ask_id = $2, wrapped_up_at = NULL
     WHERE conversation_id = $1 AND started_at IS NULL`,
    [conversationId, taskAskId],
  );
}

export async function saveThreadReport(
  db: Queryable,
  conversationId: string,
  report: ThreadReport,
  runId: string | null = null,
): Promise<boolean> {
  return changed(
    db,
    `UPDATE threads SET report = $2,
       reported_at = COALESCE((SELECT finished_at FROM runs WHERE id = $3), now())
     WHERE conversation_id = $1`,
    [conversationId, JSON.stringify(report), runId],
  );
}

export async function saveThreadReportRecord(
  db: Queryable,
  conversationId: string,
  read: ThreadReport,
  report: ThreadReport,
): Promise<boolean> {
  return changed(
    db,
    `UPDATE threads SET report = $2
     WHERE conversation_id = $1 AND $3::jsonb @> report AND report @> ($3::jsonb - 'said'::text)`,
    [conversationId, JSON.stringify(report), JSON.stringify(read)],
  );
}

export async function claimWrapUp(
  db: Queryable,
  parentConversationId: string,
  threadChatIds: readonly string[],
): Promise<boolean> {
  return changed(
    db,
    `UPDATE threads SET wrapped_up_at = now()
     WHERE parent_conversation_id = $1 AND conversation_id = ANY($2::uuid[])
       AND wrapped_up_at IS NULL`,
    [parentConversationId, threadChatIds],
  );
}

export async function leaveDeletedParent(
  client: Queryable,
  parentConversationId: string,
): Promise<void> {
  await client.query(
    `UPDATE threads sc SET parent_title = c.title, approval_id = NULL FROM conversations c
     WHERE c.id = $1 AND sc.parent_conversation_id = c.id`,
    [parentConversationId],
  );
}

async function summariesOf(
  db: Queryable,
  ids: readonly string[],
  withoutReport = false,
): Promise<Map<string, ConversationSummary>> {
  const query = withoutReport
    ? summaryQuery.replace(THREAD_REPORT, 'NULL AS thread_report')
    : summaryQuery;
  const { rows } = await db.query<ConversationSummaryRow>(`${query} WHERE c.id = ANY($1::uuid[])`, [
    ids,
  ]);
  const summaries = await withChatBranches(db, rows.map(toConversationSummary));
  return new Map(summaries.map((summary) => [summary.id, summary]));
}

export async function pullRequestsOf(
  db: Queryable,
  ids: readonly string[],
): Promise<Map<string, ThreadPullRequest>> {
  const { rows } = await db.query<PullRow>(
    `SELECT DISTINCT ON (conversation_id) conversation_id, number, url, pr_state, checks
     FROM pr_watches WHERE conversation_id = ANY($1::uuid[])
     ORDER BY conversation_id, (pr_state = 'open') DESC, created_at DESC`,
    [ids],
  );
  return new Map(
    rows.map((row) => [
      row.conversation_id,
      { number: row.number, url: row.url, state: row.pr_state, checks: row.checks },
    ]),
  );
}

function whyNeedsUser(summary: ConversationSummary): string | null {
  if (summary.thread?.status !== 'needs_you') return null;
  if (summary.attention) return summary.attention.title;
  const run = summary.latestRun;
  if (run?.status === 'succeeded') return REPORTED_BLOCKER;
  if (run?.status === 'cancelled') return TURN_STOPPED;
  return run?.error ?? TURN_FAILED;
}

function refsTo(ids: readonly string[], chats: Map<string, ConversationSummary>): ChatRef[] {
  return ids.flatMap((id) => {
    const chat = chats.get(id);
    return chat ? [{ id, title: chat.title }] : [];
  });
}

async function heldReasons(
  db: Queryable,
  parentConversationId: string | null,
): Promise<Map<string, string>> {
  if (parentConversationId === null) return new Map();
  const pieces = await planOf(db, parentConversationId);
  const plan = new Map(pieces.map((piece) => [piece.id, piece]));
  return new Map(
    pieces.flatMap((piece) => {
      const reason = heldReason(piece, plan);
      return reason === null ? [] : [[piece.id, reason] as const];
    }),
  );
}

export async function threadRow(db: Queryable, conversationId: string, withoutReport = false) {
  const stored = await getThread(db, conversationId);
  if (!stored) return null;
  const rows = stored.parentConversationId
    ? await rowsOf(
        db,
        await listThreads(db, stored.parentConversationId),
        stored.parentConversationId,
        withoutReport,
      )
    : await rowsOf(db, [stored], null, withoutReport);
  return rows.find((row) => row.id === conversationId) ?? null;
}

export async function threadRows(
  db: Queryable,
  parentConversationId: string,
): Promise<ThreadRow[]> {
  return rowsOf(db, await listThreads(db, parentConversationId), parentConversationId);
}

export async function userStartedThreadIds(
  db: Queryable,
  threadIds: readonly string[],
): Promise<Set<string>> {
  if (threadIds.length === 0) return new Set();
  const { rows } = await db.query<{ conversation_id: string }>(
    `SELECT conversation_id FROM thread_suggestions
     WHERE conversation_id = ANY($1::uuid[]) AND started_by = 'user'`,
    [threadIds],
  );
  return new Set(rows.map((row) => row.conversation_id));
}

export interface RanModel {
  provider: string;
  acpAgentId: string | null;
  chatAgentId: string | null;
  model: string;
}

interface ChosenAgent {
  provider: string | null;
  model: string | null;
  acpAgentId?: string | null | undefined;
}

function onDefault(model: string | null): boolean {
  return model === null || model === AGENT_DEFAULT_MODEL;
}

export function ranModelOn(
  ran: readonly RanModel[] | undefined,
  chosen: ChosenAgent | undefined,
): string | null {
  if (!ran || !chosen || !onDefault(chosen.model)) return null;
  const agentId = chosen.acpAgentId ?? null;
  const same = ran.find((run) => run.provider === chosen.provider && run.acpAgentId === agentId);
  return same?.model ?? null;
}

function threadRanModel(
  ran: readonly RanModel[] | undefined,
  startedWith: ThreadStartedWith,
): string | null {
  return ranModelOn(ran, { ...startedWith, acpAgentId: ran?.[0]?.chatAgentId ?? null });
}

export async function lastRanModels(
  db: Queryable,
  ids: readonly string[],
): Promise<Map<string, RanModel[]>> {
  const { rows } = await db.query<{ id: string } & RanModel>(
    `SELECT DISTINCT ON (r.conversation_id, r.provider, r.acp_agent_id)
       r.conversation_id AS id, r.provider, r.acp_agent_id AS "acpAgentId",
       c.acp_agent_id AS "chatAgentId", r.used_model AS model
     FROM runs r JOIN conversations c ON c.id = r.conversation_id
     WHERE r.conversation_id = ANY($1::uuid[]) AND r.parent_run_id IS NULL
       AND (r.model IS NULL OR r.model = $2)
       AND r.used_model IS NOT NULL AND r.used_model <> $2
     ORDER BY r.conversation_id, r.provider, r.acp_agent_id, r.created_at DESC`,
    [ids, AGENT_DEFAULT_MODEL],
  );
  const byChat = new Map<string, RanModel[]>();
  for (const { id, ...ran } of rows) byChat.set(id, [...(byChat.get(id) ?? []), ran]);
  return byChat;
}

async function rowsOf(
  db: Queryable,
  stored: readonly StoredThread[],
  parentConversationId: string | null,
  withoutReport = false,
): Promise<ThreadRow[]> {
  const ids = stored.map((piece) => piece.conversationId);
  if (ids.length === 0) return [];
  const [chats, pulls, held, byUser, ran] = await Promise.all([
    summariesOf(db, ids, withoutReport),
    pullRequestsOf(db, ids),
    heldReasons(db, parentConversationId),
    userStartedThreadIds(db, ids),
    lastRanModels(db, ids),
  ]);
  return stored.flatMap((piece) => {
    const chat = chats.get(piece.conversationId);
    if (!chat?.thread) return [];
    return [
      {
        id: piece.conversationId,
        title: chat.title,
        position: piece.position,
        status: chat.thread.status,
        why: whyNeedsUser(chat) ?? held.get(piece.conversationId) ?? null,
        task: piece.task,
        branch: chat.branch ?? null,
        pullRequest: pulls.get(piece.conversationId) ?? null,
        startedWith: piece.startedWith,
        ranModel: threadRanModel(ran.get(piece.conversationId), piece.startedWith),
        startedByYou: byUser.has(piece.conversationId),
        stackedOn: refsTo(piece.stackedOn ? [piece.stackedOn] : [], chats)[0] ?? null,
        startsAfter: refsTo(piece.startsAfter, chats),
        startedAt: piece.startedAt ? piece.startedAt.toISOString() : null,
        report: piece.report,
        reportedAt: piece.reportedAt ? piece.reportedAt.toISOString() : null,
      },
    ];
  });
}

export async function listThreadStarts(
  db: Queryable,
  conversationId: string,
): Promise<ThreadsStart[]> {
  const { rows } = await db.query<{ run_id: string; content: unknown }>(
    `SELECT e.run_id, e.payload->'content' AS content
     FROM run_events e
     JOIN runs r ON r.id = e.run_id
     WHERE r.conversation_id = $1
       AND e.type = 'ACTIVITY_SNAPSHOT' AND e.payload->>'activityType' = $2
     ORDER BY e.created_at, e.seq`,
    [conversationId, THREADS_STARTED_ACTIVITY],
  );
  return rows.flatMap((row) => {
    const start = threadsStartSchema.safeParse({ ...Object(row.content), runId: row.run_id });
    return start.success ? [start.data] : [];
  });
}
