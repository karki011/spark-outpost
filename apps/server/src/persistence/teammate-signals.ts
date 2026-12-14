import {
  SPARK_JOB_WORKFLOW_ID,
  TEAMMATE_FAILED_FRESH_MS,
  TEAMMATE_NEEDS_YOU_KEYS_MAX,
  TEAMMATE_WORKING_IN_MAX,
  teammateState,
  type RunStatus,
  type Teammate,
  type TeammateActivity,
  type TeammateChatSignal,
  type TeammateView,
  type TeammateWork,
  type TeammateWorkKind,
  type WorkflowRunSource,
} from '@spark-outpost/contracts';
import {
  NO_SPARK_ATTENTION,
  attentionWithOwners,
  sparkAttention,
  type SparkAttention,
} from './attention-owners.ts';
import { QUIET_CLEAN_TICK } from './attention-items.ts';
import type { Queryable } from './db.ts';
import { unreadFindings } from './spark-findings.ts';

const FIRST_PROJECT = `(SELECT p.name FROM conversation_projects cp
  JOIN projects p ON p.id = cp.project_id
  WHERE cp.conversation_id = c.id ORDER BY cp.position LIMIT 1)`;

const OPEN_STATUSES: readonly RunStatus[] = ['queued', 'running', 'awaiting_approval'];

interface ChatRow {
  teammate_id: string;
  conversation_id: string;
  title: string;
  updated_at: Date;
  project_name: string | null;
  run_id: string | null;
  status: RunStatus | null;
  started_at: Date | null;
  finished_at: Date | null;
  has_messages: boolean;
}

async function chatSignals(db: Queryable, workspaceId: string): Promise<ChatRow[]> {
  const { rows } = await db.query<ChatRow>(
    `SELECT c.teammate_id, c.id AS conversation_id, c.title, c.updated_at,
       ${FIRST_PROJECT} AS project_name, r.id AS run_id, r.status, r.created_at AS started_at,
       r.finished_at,
       EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id) AS has_messages
     FROM conversations c
     LEFT JOIN LATERAL (
       SELECT id, status, created_at, finished_at FROM runs
       WHERE conversation_id = c.id AND parent_run_id IS NULL AND NOT (${QUIET_CLEAN_TICK})
       ORDER BY created_at DESC LIMIT 1
     ) r ON true
     WHERE c.workspace_id = $1 AND c.teammate_id IS NOT NULL AND c.archived_at IS NULL`,
    [workspaceId],
  );
  return rows;
}

interface JobRow {
  teammate_id: string;
  run_id: string;
  parent_run_id: string;
  conversation_id: string;
  title: string;
  project_name: string | null;
  status: RunStatus;
  started_at: Date;
  finished_at: Date | null;
  step: boolean;
  workflow_id: string | null;
  workflow_name: string | null;
  workflow_source: WorkflowRunSource | null;
}

async function jobSignals(db: Queryable, workspaceId: string, now: Date): Promise<JobRow[]> {
  const { rows } = await db.query<JobRow>(
    `WITH jobs AS (
       SELECT r.route->'spark'->>'id' AS teammate_id, r.id AS run_id, r.parent_run_id,
         r.conversation_id, r.status, r.created_at AS started_at, r.finished_at,
         (r.route->'spark' ? 'step') AS step
       FROM runs r JOIN conversations c ON c.id = r.conversation_id
       WHERE c.workspace_id = $1 AND c.kind <> 'crew' AND c.archived_at IS NULL
         AND r.parent_run_id IS NOT NULL AND r.route->'spark' ? 'id'
         AND NOT (r.route->'spark' ? 'test')
         AND (r.status = ANY($2::text[]) OR r.finished_at >= $3)
     ), picked AS (
       SELECT * FROM jobs WHERE status = ANY($2::text[])
       UNION ALL
       (SELECT DISTINCT ON (teammate_id) * FROM jobs
        WHERE NOT (status = ANY($2::text[])) AND finished_at IS NOT NULL
        ORDER BY teammate_id, finished_at DESC)
     )
     SELECT picked.*, c.title, ${FIRST_PROJECT} AS project_name,
       w.workflow_id, w.workflow_name, w.source AS workflow_source
     FROM picked
     JOIN conversations c ON c.id = picked.conversation_id
     LEFT JOIN LATERAL (
       SELECT wr.workflow_id, wr.workflow_name, wr.source FROM workflow_run_steps s
       JOIN workflow_runs wr ON wr.id = s.workflow_run_id
       WHERE s.run_id = picked.run_id LIMIT 1
     ) w ON true`,
    [workspaceId, OPEN_STATUSES, new Date(now.getTime() - TEAMMATE_FAILED_FRESH_MS)],
  );
  return rows;
}

function isOpen(status: RunStatus | null): boolean {
  return status !== null && OPEN_STATUSES.includes(status);
}

function jobKind(row: JobRow): TeammateWorkKind {
  if (row.workflow_source === 'schedule' || row.workflow_source === 'catch_up') return 'check';
  return row.step && row.workflow_id !== SPARK_JOB_WORKFLOW_ID ? 'step' : 'job';
}

interface Piece {
  startedAt: Date;
  work: TeammateWork;
}

function chatPiece(row: ChatRow): Piece[] {
  if (!isOpen(row.status) || row.run_id === null || row.started_at === null) return [];
  return [
    {
      startedAt: row.started_at,
      work: {
        runId: row.run_id,
        conversationId: row.conversation_id,
        conversationTitle: row.title,
        projectName: row.project_name,
        workflowName: null,
        kind: 'chat',
      },
    },
  ];
}

function jobPiece(row: JobRow): Piece {
  const kind = jobKind(row);
  return {
    startedAt: row.started_at,
    work: {
      runId: row.run_id,
      conversationId: row.conversation_id,
      conversationTitle: row.title,
      projectName: row.project_name,
      workflowName: kind === 'job' ? null : row.workflow_name,
      kind,
    },
  };
}

function runningPieces(chats: readonly ChatRow[], jobs: readonly JobRow[]): Piece[] {
  const turns = chats.flatMap(chatPiece);
  const counted = new Set(turns.map((piece) => piece.work.runId));
  const handedOff = jobs
    .filter((row) => isOpen(row.status) && !counted.has(row.parent_run_id))
    .map(jobPiece);
  return [...turns, ...handedOff].sort(
    (a, b) =>
      b.startedAt.getTime() - a.startedAt.getTime() || (a.work.runId < b.work.runId ? -1 : 1),
  );
}

function runSignal(
  row: { status: RunStatus | null; finished_at: Date | null },
  doneSeen: boolean,
): TeammateChatSignal {
  return {
    status: row.status === 'awaiting_approval' ? 'running' : row.status,
    needsInput: false,
    finishedAt: row.finished_at?.toISOString() ?? null,
    doneSeen,
  };
}

const WAITING_ON_USER: TeammateChatSignal = { status: null, needsInput: true, finishedAt: null };

function lastActivity(rows: readonly ChatRow[]): TeammateActivity | null {
  const latest = rows
    .filter((row) => row.has_messages)
    .reduce<ChatRow | null>(
      (best, row) => (!best || row.updated_at > best.updated_at ? row : best),
      null,
    );
  return latest
    ? {
        conversationId: latest.conversation_id,
        title: latest.title,
        at: latest.updated_at.toISOString(),
      }
    : null;
}

interface SparkSignals {
  chats: readonly ChatRow[];
  jobs: readonly JobRow[];
  attention: SparkAttention;
  found: number;
}

function teammateView(teammate: Teammate, signals: SparkSignals, now: Date): TeammateView {
  const { chats, jobs, attention, found } = signals;
  const pieces = runningPieces(chats, jobs);
  const runs = [
    ...chats.map((row) =>
      runSignal(row, row.run_id === null || !attention.doneRunIds.has(row.run_id)),
    ),
    ...jobs.map((row) => runSignal(row, true)),
    ...(attention.needsYou > 0 ? [WAITING_ON_USER] : []),
  ];
  return {
    ...teammate,
    state: teammateState(runs, now),
    chatCount: chats.filter((row) => row.has_messages).length,
    lastActivity: lastActivity(chats),
    running: pieces.length,
    needsYou: attention.needsYou,
    needsYouKeys: attention.needsYouKeys.slice(0, TEAMMATE_NEEDS_YOU_KEYS_MAX),
    workingIn: pieces.slice(0, TEAMMATE_WORKING_IN_MAX).map((piece) => piece.work),
    foundSomething: found,
  };
}

function bySpark<Row extends { teammate_id: string }>(rows: readonly Row[]): Map<string, Row[]> {
  const grouped = new Map<string, Row[]>();
  for (const row of rows) {
    const list = grouped.get(row.teammate_id);
    if (list) list.push(row);
    else grouped.set(row.teammate_id, [row]);
  }
  return grouped;
}

export async function teammateViews(
  db: Queryable,
  workspaceId: string,
  teammates: readonly Teammate[],
  now: Date,
): Promise<TeammateView[]> {
  const [chatRows, jobRows, owned, findings] = await Promise.all([
    chatSignals(db, workspaceId),
    jobSignals(db, workspaceId, now),
    attentionWithOwners(db, workspaceId, now),
    unreadFindings(db, workspaceId),
  ]);
  const chats = bySpark(chatRows);
  const jobs = bySpark(jobRows);
  const attention = sparkAttention(owned);
  return teammates.map((teammate) =>
    teammateView(
      teammate,
      {
        chats: chats.get(teammate.id) ?? [],
        jobs: jobs.get(teammate.id) ?? [],
        attention: attention.get(teammate.id) ?? NO_SPARK_ATTENTION,
        found: findings.get(teammate.id) ?? 0,
      },
      now,
    ),
  );
}
