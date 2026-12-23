import {
  reportAsksForReview,
  reportBlocked,
  runStatusSchema,
  threadReportSchema,
  threadSettledSchema,
  threadPullStateSchema,
  threadStatus,
  type ConversationSummary,
} from '@spark-outpost/contracts';
import { PAUSED_BY_STOP } from './queue-pause.ts';
import { CHAT_CHECK_STAGE, checkRunning, checkStageLine } from '../threads/checks/stage.ts';

export const CHAT_TASK_QUEUED = `(
      EXISTS (SELECT 1 FROM chat_queue q
        WHERE q.conversation_id = c.id AND NOT ${PAUSED_BY_STOP})
      OR EXISTS (
        SELECT 1 FROM chat_asks ask
        WHERE ask.to_conversation_id = c.id AND ask.delivered_as IS NULL
          AND ask.settled_at IS NULL
      )
    )`;

export const CHAT_PULL_STATE = `(
      SELECT CASE WHEN bool_or(pull.pr_state = 'open') THEN 'open'
        WHEN bool_or(pull.pr_state = 'merged') THEN 'merged'
        WHEN count(*) > 0 THEN 'closed' END
      FROM pr_watches pull WHERE pull.conversation_id = c.id
    )`;

export const CHAT_KEPT_CHANGES = `EXISTS (
      SELECT 1 FROM task_outcomes kept_outcome
      JOIN runs kept_run ON kept_run.id = kept_outcome.run_id
      WHERE kept_run.conversation_id = c.id AND kept_outcome.kept->'files'->0 IS NOT NULL
    )`;

export const THREAD_REPORT = 'sc.report AS thread_report';

export const THREAD_SETTLED = `CASE WHEN sc.settled_at IS NOT NULL THEN jsonb_build_object(
      'at', to_char(sc.settled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'by', sc.settled_by, 'reason', sc.settle_reason, 'approvalId', sc.settle_approval_id) END`;

export const THREAD_COLUMNS = `sc.position AS thread_position,
    sc.parent_conversation_id AS thread_parent_id,
    COALESCE(pc.title, sc.parent_title) AS thread_parent_title,
    sc.started_at IS NOT NULL AS thread_started,
    CASE WHEN sc.conversation_id IS NOT NULL THEN ${CHAT_TASK_QUEUED} END AS thread_task_queued,
    CASE WHEN sc.conversation_id IS NOT NULL THEN ${CHAT_PULL_STATE} END AS thread_pull_state,
    CASE WHEN sc.conversation_id IS NOT NULL THEN ${CHAT_KEPT_CHANGES} END AS thread_kept_changes,
    CASE WHEN sc.conversation_id IS NOT NULL THEN ${CHAT_CHECK_STAGE} END AS thread_check_stage,
    ${THREAD_REPORT},
    ${THREAD_SETTLED} AS thread_settled,
    (SELECT count(*)::int FROM threads piece
     WHERE piece.parent_conversation_id = c.id) AS thread_count`;

export const THREAD_JOINS = `LEFT JOIN threads sc ON sc.conversation_id = c.id
  LEFT JOIN conversations pc ON pc.id = sc.parent_conversation_id`;

export interface ThreadSummaryRow {
  thread_position?: number | null;
  thread_parent_id?: string | null;
  thread_parent_title?: string | null;
  thread_started?: boolean | null;
  thread_task_queued?: boolean | null;
  thread_pull_state?: string | null;
  thread_kept_changes?: boolean | null;
  thread_report?: unknown;
  thread_check_stage?: unknown;
  thread_settled?: unknown;
  thread_count?: number | null;
}

interface ChatState {
  archived: boolean;
  needsInput: boolean;
  runStatus: string | null;
}

type ThreadFields = Pick<ConversationSummary, 'parent' | 'formerParent' | 'thread' | 'threadCount'>;

function parentOf(row: ThreadSummaryRow): Pick<ThreadFields, 'parent' | 'formerParent'> {
  const title = row.thread_parent_title ?? '';
  if (row.thread_parent_id) return { parent: { id: row.thread_parent_id, title } };
  return { formerParent: { title } };
}

function storedReport(stored: unknown) {
  return threadReportSchema.safeParse(stored).data ?? null;
}

function blockedBy(stored: unknown): boolean {
  const report = storedReport(stored);
  return report !== null && reportBlocked(report);
}

function reviewRequestedBy(stored: unknown): boolean {
  const report = storedReport(stored);
  return report !== null && reportAsksForReview(report);
}

export function threadFields(row: ThreadSummaryRow, chat: ChatState): ThreadFields {
  const count = row.thread_count ? { threadCount: row.thread_count } : {};
  if (row.thread_position === null || row.thread_position === undefined) return count;
  const settled = threadSettledSchema.safeParse(row.thread_settled).data ?? null;
  const stage = settled ? null : checkStageLine(row.thread_check_stage);
  const status = threadStatus({
    started: row.thread_started === true,
    archived: chat.archived,
    needsInput: chat.needsInput,
    runStatus: runStatusSchema.safeParse(chat.runStatus).data ?? null,
    taskQueued: row.thread_task_queued === true,
    pullRequest: threadPullStateSchema.safeParse(row.thread_pull_state).data ?? null,
    keptChanges: row.thread_kept_changes === true,
    blocked: blockedBy(row.thread_report),
    reviewRequested: reviewRequestedBy(row.thread_report),
    checking: stage !== null,
    settled: settled !== null,
  });
  const thread = {
    position: row.thread_position,
    status,
    ...(stage ? { stage } : {}),
    ...(!settled && checkRunning(row.thread_check_stage) ? { checkRunning: true } : {}),
    ...(settled ? { settled } : {}),
  };
  return { ...count, ...parentOf(row), thread };
}
