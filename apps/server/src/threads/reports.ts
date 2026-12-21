import type { ReportCheck, ThreadReport } from '@spark-outpost/contracts';
import { redactText, storableText } from '../audit/redact.ts';
import { recordKeptChanges } from '../outcomes/record.ts';
import {
  insertChatAsk,
  latestReportAskFrom,
  rewriteReportAsk,
  settleChatAsk,
  type AskOutcome,
  type EndedAsk,
} from '../persistence/chat-asks.ts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { taskAskProgress, taskTurnReplies } from '../persistence/task-asks.ts';
import {
  insertSuggestions,
  newSuggestionIds,
  suggestionIdsOf,
} from '../persistence/thread-suggestions.ts';
import {
  getThread,
  userStartedThreadIds,
  saveThreadReport,
  saveThreadReportRecord,
  threadRow,
} from '../persistence/threads.ts';
import { auditAskEnd, storedMessage } from './asks.ts';
import { reportFacts, type ReadBranchWork } from './report-facts.ts';
import type { StatedResult } from './stated-result.ts';
import {
  buildReport,
  recordLine,
  reportText,
  type ReportFacts,
  type ReportTurn,
} from './report.ts';

export interface EndedTurn extends ReportTurn {
  runId: string | null;
}

export async function reportsToParent(db: Queryable, ended: EndedAsk): Promise<boolean> {
  const { ask } = ended;
  if (ask.kind === 'task') return true;
  if (ask.kind !== 'message' || ask.deliveredAs !== 'turn' || ask.from.id === null) return false;
  return (await getThread(db, ask.to.id))?.parentConversationId === ask.from.id;
}

async function workspaceOf(db: Queryable, conversationId: string | null): Promise<string | null> {
  if (conversationId === null) return null;
  const { rows } = await db.query<{ workspace_id: string }>(
    'SELECT workspace_id FROM conversations WHERE id = $1',
    [conversationId],
  );
  return rows[0]?.workspace_id ?? null;
}

async function keptChangesRecorded(
  db: Queryable,
  conversationId: string,
  turn: EndedTurn,
): Promise<void> {
  if (turn.status !== 'succeeded' || turn.runId === null) return;
  const workspaceId = await workspaceOf(db, conversationId);
  if (workspaceId) await recordKeptChanges(db, workspaceId, turn.runId);
}

export async function reportOf(
  db: Queryable,
  conversationId: string,
  turn: EndedTurn,
  read?: ReadBranchWork,
  stated: StatedResult | null = null,
): Promise<ThreadReport | null> {
  await keptChangesRecorded(db, conversationId, turn);
  const row = await threadRow(db, conversationId, true);
  if (!row) return null;
  const reply = storableText(redactText(turn.reply));
  return buildReport({ ...turn, reply }, await reportFacts(db, row, read), stated);
}

async function taskReply(db: Queryable, ended: EndedAsk, joined: boolean): Promise<string> {
  if (!joined) return ended.finalReply;
  const replies = await taskTurnReplies(db, ended.ask.id);
  return replies.length > 0 ? replies.join('\n\n') : ended.finalReply;
}

function outcomeOf(report: ThreadReport): AskOutcome {
  return report.reason === null
    ? { state: 'replied' }
    : { state: 'no_reply', reason: report.reason };
}

async function startedByUser(db: Queryable, conversationId: string): Promise<boolean> {
  return (await userStartedThreadIds(db, [conversationId])).has(conversationId);
}

export async function taskReport(
  db: Queryable,
  ended: EndedAsk,
  read?: ReadBranchWork,
  fixed = false,
): Promise<ThreadReport | null> {
  const { ask } = ended;
  const progress = await taskAskProgress(db, ask.id);
  const turn = {
    runId: ask.runId,
    status: ended.runStatus,
    reply: await taskReply(db, ended, fixed || progress.nudges > 0),
    error: ended.error,
  };
  return reportOf(db, ask.to.id, turn, read, progress.stated);
}

function withCheck(report: ThreadReport, check: ReportCheck | undefined): ThreadReport {
  if (!check) return report;
  const reviewAsked = check.verdict === 'open' && report.status === 'done';
  return { ...report, check, ...(reviewAsked ? { status: 'ready_for_review' } : {}) };
}

export async function sendReport(
  db: Db,
  ended: EndedAsk,
  read?: ReadBranchWork,
  check?: ReportCheck,
): Promise<string | null> {
  const { ask } = ended;
  const fixed = check?.verdict === 'fixed' || check?.verdict === 'open';
  const built = await taskReport(db, ended, read, fixed && check.found > 0);
  if (!built) return null;
  const report = withCheck(built, check);
  const userStarted = await startedByUser(db, ask.to.id);
  const reportId = await withTransaction(db, async (client) => {
    if (!(await settleChatAsk(client, ask.id, outcomeOf(report), ask.runId))) return null;
    await saveThreadReport(client, ask.to.id, report, ask.runId);
    const workspaceId = await workspaceOf(client, ask.from.id);
    if (workspaceId === null) return null;
    const id = newId();
    const suggestionIds = newSuggestionIds(report.suggested.length);
    await insertChatAsk(client, {
      id,
      workspaceId,
      kind: 'report',
      fromConversationId: ask.to.id,
      fromRunId: ask.runId,
      fromTitle: ask.to.title,
      toConversationId: ask.from.id!,
      body: storedMessage(reportText(report, suggestionIds, userStarted)),
      replyTo: ask.id,
      wantsReply: false,
      report,
    });
    await insertSuggestions(client, id, report.suggested, suggestionIds);
    return id;
  });
  if (reportId) {
    await auditAskEnd(db, ask, 'report', report.reason ?? 'its turn succeeded').catch(
      () => undefined,
    );
  }
  return reportId;
}

function withRecord(report: ThreadReport, facts: ReportFacts): ThreadReport {
  return {
    ...report,
    branch: facts.branch,
    committed: facts.committed,
    pushed: facts.pushed,
    pullRequest: facts.pullRequest,
  };
}

const RECORD_REFRESH_TRIES = 3;

interface RecordRefresh {
  refreshed: boolean;
  outrun: boolean;
}

async function refreshRecordOnce(
  db: Queryable,
  conversationId: string,
  read?: ReadBranchWork,
): Promise<RecordRefresh> {
  const row = await threadRow(db, conversationId);
  if (!row) return { refreshed: false, outrun: false };
  const facts = await reportFacts(db, row, read);
  const now = recordLine(facts);
  const writes: boolean[] = [];
  if (row.report && recordLine(row.report) !== now) {
    const report = withRecord(row.report, facts);
    writes.push(await saveThreadReportRecord(db, conversationId, row.report, report));
  }
  const sent = await latestReportAskFrom(db, conversationId);
  if (sent?.report && recordLine(sent.report) !== now) {
    const report = withRecord(sent.report, facts);
    const ids = await suggestionIdsOf(db, sent.id);
    const body = storedMessage(reportText(report, ids, await startedByUser(db, conversationId)));
    writes.push(await rewriteReportAsk(db, sent.id, sent.report, report, body));
  }
  return { refreshed: writes.includes(true), outrun: writes.includes(false) };
}

export async function refreshReportRecord(
  db: Queryable,
  conversationId: string,
  read?: ReadBranchWork,
): Promise<boolean> {
  let refreshed = false;
  for (let tries = 0; tries < RECORD_REFRESH_TRIES; tries += 1) {
    const pass = await refreshRecordOnce(db, conversationId, read);
    refreshed ||= pass.refreshed;
    if (!pass.outrun) break;
  }
  return refreshed;
}

interface LaterTurn {
  conversation_id: string;
  run_id: string;
  status: ReportTurn['status'];
  error: string | null;
  reply: string;
}

export async function refreshReports(db: Db, read?: ReadBranchWork): Promise<number> {
  const { rows } = await db.query<LaterTurn>(
    `SELECT s.conversation_id, r.id AS run_id, r.status, r.error,
       COALESCE(said.final_reply, said.content, '') AS reply
     FROM threads s
     JOIN LATERAL (
       SELECT id, status, error, finished_at FROM runs
       WHERE conversation_id = s.conversation_id AND parent_run_id IS NULL
       ORDER BY created_at DESC, id DESC LIMIT 1
     ) r ON true
     LEFT JOIN LATERAL (
       SELECT m.content, m.final_reply FROM messages m
       WHERE m.run_id = r.id AND m.role = 'assistant'
       ORDER BY m.created_at, m.id LIMIT 1
     ) said ON true
     WHERE s.started_at IS NOT NULL
       AND r.status NOT IN ('queued', 'running', 'awaiting_approval')
       AND r.finished_at > COALESCE(s.reported_at, s.started_at)
       AND NOT EXISTS (
         SELECT 1 FROM chat_asks a
         WHERE a.run_id = r.id AND a.state = 'waiting' AND a.delivered_as = 'turn'
       )
     ORDER BY s.conversation_id`,
  );
  let refreshed = 0;
  for (const row of rows) {
    const turn = { runId: row.run_id, status: row.status, reply: row.reply, error: row.error };
    const report = await reportOf(db, row.conversation_id, turn, read);
    if (report && (await saveThreadReport(db, row.conversation_id, report, row.run_id)))
      refreshed += 1;
  }
  return refreshed;
}
