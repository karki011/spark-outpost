import {
  PLAN_DOCUMENT_MAX_LENGTH,
  PLAN_DRAFT_ACTIVITY,
  PLAN_SAVED_OPTION,
  type ConversationPlans,
  type PlanDocument,
  type PlanDraft,
  type PlanDocumentSource,
  type PlanDocumentStatus,
  type PlanLine,
} from '@spark-outpost/contracts';
import { withTransaction, type Db, type DbClient, type Queryable } from './db.ts';
import { newId } from './ids.ts';
import { retitleFromPlan } from './plan-title.ts';
import { outlinePlan } from '../plans/agreed-block.ts';
import { isExitPlanAllow, PLAN_MODE_ID } from '../plans/plan-mode.ts';
import { agentHoldsThePlan } from '../plans/simple-plan-turn.ts';

interface PlanDocumentRow {
  id: string;
  conversation_id: string;
  task_id: string | null;
  version: number;
  status: PlanDocumentStatus;
  source: PlanDocumentSource;
  body: string;
  source_run_id: string | null;
  source_message_id: string | null;
  approved_at: Date | null;
  approved_by: 'user' | 'jev' | null;
  approved_option: string | null;
  approved_commit: string | null;
  created_at: Date;
}

export interface PlanApproval {
  by: 'user' | 'jev';
  option: string | null;
  runId: string | null;
  commit: string | null;
  approvalId?: string | null;
}

export interface NewPlanDocument {
  conversationId: string;
  taskId: string | null;
  source: PlanDocumentSource;
  body: string;
  sourceRunId: string | null;
  sourceMessageId?: string | null;
  toolCallId?: string | null;
  approval?: PlanApproval;
}

export class PlanDocumentError extends Error {}

const NOT_AWAITING_APPROVAL = 'That plan is no longer waiting for approval.';

function toPlanDocument(row: PlanDocumentRow): PlanDocument {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    taskId: row.task_id,
    version: row.version,
    status: row.status,
    source: row.source,
    body: row.body,
    sourceRunId: row.source_run_id,
    sourceMessageId: row.source_message_id,
    approvedAt: row.approved_at?.toISOString() ?? null,
    approvedBy: row.approved_by,
    approvedOption: row.approved_option,
    approvedCommit: row.approved_commit,
    createdAt: row.created_at.toISOString(),
  };
}

function planBody(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) throw new PlanDocumentError('A plan needs some text to save.');
  return trimmed.slice(0, PLAN_DOCUMENT_MAX_LENGTH);
}

async function supersedeApproved(client: DbClient, conversationId: string, keep: string) {
  await client.query(
    `UPDATE plan_documents SET status = 'superseded'
     WHERE conversation_id = $1 AND status = 'approved' AND id <> $2`,
    [conversationId, keep],
  );
}

export async function insertPlanDocument(db: Db, plan: NewPlanDocument): Promise<PlanDocument> {
  const body = planBody(plan.body);
  const approval = plan.approval ?? null;
  return withTransaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [plan.conversationId]);
    const { rows } = await client.query<PlanDocumentRow>(
      `INSERT INTO plan_documents (id, conversation_id, task_id, version, status, source, body,
         source_run_id, source_message_id, tool_call_id, approved_at, approved_by,
         approved_option, approved_run_id, approved_commit)
       SELECT $1, $2, $3, COALESCE(MAX(version), 0) + 1, $4, $5, $6, $7, $8, $9,
         CASE WHEN $4 = 'approved' THEN now() END, $10, $11, $12, $13
       FROM plan_documents WHERE conversation_id = $2
       RETURNING *`,
      [
        newId(),
        plan.conversationId,
        plan.taskId,
        approval ? 'approved' : 'proposed',
        plan.source,
        body,
        plan.sourceRunId,
        plan.sourceMessageId ?? null,
        plan.toolCallId ?? null,
        approval?.by ?? null,
        approval?.option ?? null,
        approval?.runId ?? null,
        approval?.commit ?? null,
      ],
    );
    const row = rows[0]!;
    if (approval) {
      await supersedeApproved(client, plan.conversationId, row.id);
      if (approval.by === 'user') {
        await retitleFromPlan(client, plan.conversationId, row.body, approval.runId);
      }
    }
    return toPlanDocument(row);
  });
}

export async function approvePlanDocument(
  db: Db,
  id: string,
  approval: PlanApproval,
): Promise<PlanDocument> {
  return withTransaction(db, async (client) => {
    const { rows } = await client.query<PlanDocumentRow>(
      `UPDATE plan_documents SET status = 'approved', approved_at = now(), approved_by = $2,
         approved_option = $3, approved_run_id = $4, approved_commit = $5, approval_id = $6
       WHERE id = $1 AND status = 'proposed'
       RETURNING *`,
      [
        id,
        approval.by,
        approval.option,
        approval.runId,
        approval.commit,
        approval.approvalId ?? null,
      ],
    );
    const row = rows[0];
    if (!row) throw new PlanDocumentError(NOT_AWAITING_APPROVAL);
    await supersedeApproved(client, row.conversation_id, row.id);
    if (approval.by === 'user') {
      await retitleFromPlan(client, row.conversation_id, row.body, approval.runId);
    }
    return toPlanDocument(row);
  });
}

export async function rejectPlanDocument(
  db: Queryable,
  id: string,
  approvalId: string | null,
): Promise<PlanDocument> {
  const { rows } = await db.query<PlanDocumentRow>(
    `UPDATE plan_documents SET status = 'rejected', approval_id = $2
     WHERE id = $1 AND status = 'proposed' RETURNING *`,
    [id, approvalId],
  );
  const row = rows[0];
  if (!row) throw new PlanDocumentError(NOT_AWAITING_APPROVAL);
  return toPlanDocument(row);
}

export async function latestApprovedPlan(
  db: Queryable,
  conversationId: string,
): Promise<PlanDocument | null> {
  const { rows } = await db.query<PlanDocumentRow>(
    `SELECT * FROM plan_documents WHERE conversation_id = $1 AND status = 'approved'
     ORDER BY approved_at DESC, version DESC LIMIT 1`,
    [conversationId],
  );
  return rows[0] ? toPlanDocument(rows[0]) : null;
}

export async function latestPlanBody(
  db: Queryable,
  conversationId: string,
): Promise<string | null> {
  const { rows } = await db.query<{ body: string }>(
    'SELECT body FROM plan_documents WHERE conversation_id = $1 ORDER BY version DESC LIMIT 1',
    [conversationId],
  );
  return rows[0]?.body ?? null;
}

export async function planDocuments(
  db: Queryable,
  conversationId: string,
): Promise<PlanDocument[]> {
  const { rows } = await db.query<PlanDocumentRow>(
    'SELECT * FROM plan_documents WHERE conversation_id = $1 ORDER BY version',
    [conversationId],
  );
  return rows.map(toPlanDocument);
}

export async function planDraft(db: Queryable, conversationId: string): Promise<PlanDraft | null> {
  const { rows } = await db.query<{ run_id: string; body: string | null; writing: boolean }>(
    `WITH latest AS (
       SELECT e.run_id, e.created_at, e.payload->'content'->>'body' AS body,
         r.status IN ('queued', 'running', 'awaiting_approval') AS writing
       FROM run_events e
       JOIN runs r ON r.id = e.run_id
       WHERE r.conversation_id = $1 AND r.parent_run_id IS NULL
         AND e.type = 'ACTIVITY_SNAPSHOT' AND e.payload->>'activityType' = $2
       ORDER BY e.created_at DESC, e.seq DESC LIMIT 1
     )
     SELECT latest.run_id, latest.body, latest.writing FROM latest
     WHERE NOT EXISTS (
       SELECT 1 FROM plan_documents p
       WHERE p.conversation_id = $1
         AND (p.created_at >= latest.created_at
           OR (p.source_run_id = latest.run_id AND p.body = latest.body))
     )`,
    [conversationId, PLAN_DRAFT_ACTIVITY],
  );
  const row = rows[0];
  return row?.body ? { runId: row.run_id, body: row.body, writing: row.writing } : null;
}

export async function hasPlan(db: Queryable, conversationId: string): Promise<boolean> {
  const { rows } = await db.query(
    'SELECT 1 FROM plan_documents WHERE conversation_id = $1 LIMIT 1',
    [conversationId],
  );
  return rows.length > 0 || (await planDraft(db, conversationId)) !== null;
}

interface PlanLineRow {
  run_id: string;
  version: number;
  body: string;
  approved_option: string | null;
}

function planLines(rows: readonly PlanLineRow[]): PlanLine[] {
  const saved = Object.values(PLAN_SAVED_OPTION);
  const latest = new Map<string, PlanLine>();
  for (const row of rows) {
    const option = row.approved_option;
    if (option === null || !(saved.includes(option) || isExitPlanAllow(option))) continue;
    latest.set(row.run_id, {
      runId: row.run_id,
      version: row.version,
      items: outlinePlan(row.body).open.length,
      unit: option === PLAN_SAVED_OPTION.pieces ? 'pieces' : 'steps',
    });
  }
  return [...latest.values()];
}

export async function conversationPlans(
  db: Queryable,
  conversationId: string,
): Promise<ConversationPlans> {
  const [saved, lines, planned, inPlanMode, onCards, draft] = await Promise.all([
    db.query<{ message_id: string; version: number }>(
      `SELECT DISTINCT ON (source_message_id) source_message_id AS message_id, version
       FROM plan_documents
       WHERE conversation_id = $1 AND source_message_id IS NOT NULL
         AND status IN ('approved', 'superseded')
       ORDER BY source_message_id, version DESC`,
      [conversationId],
    ),
    db.query<PlanLineRow>(
      `SELECT COALESCE(r.parent_run_id, r.id) AS run_id, p.version, p.body, p.approved_option
       FROM plan_documents p JOIN runs r ON r.id = p.approved_run_id
       WHERE p.conversation_id = $1 AND p.source_message_id IS NULL
         AND p.status IN ('approved', 'superseded')
       ORDER BY p.version`,
      [conversationId],
    ),
    db.query<{ run_id: string }>(
      `SELECT DISTINCT COALESCE(r.parent_run_id, r.id) AS run_id
       FROM plan_documents p JOIN runs r ON r.id = p.source_run_id
       WHERE p.conversation_id = $1 AND p.source IN ('claude_plan_mode', 'codex')`,
      [conversationId],
    ),
    db.query<{ run_id: string; provider: string }>(
      `SELECT r.id AS run_id, r.provider FROM runs r
       JOIN conversations c ON c.id = r.conversation_id
       WHERE r.conversation_id = $1 AND r.parent_run_id IS NULL AND r.mode = 'do'
         AND COALESCE(r.used_mode, r.agent_mode) = $2
         AND c.kind = 'chat' AND c.session_type = 'chat'
         AND EXISTS (SELECT 1 FROM conversation_projects cp WHERE cp.conversation_id = c.id)
         AND NOT EXISTS (
           SELECT 1 FROM profiles apf WHERE apf.assistant_conversation_id = c.id
         )`,
      [conversationId, PLAN_MODE_ID],
    ),
    db.query<{ approval_id: string; document_id: string }>(
      `SELECT a.id AS approval_id, latest.id AS document_id FROM approvals a
       JOIN runs r ON r.id = a.run_id
       JOIN LATERAL (
         SELECT p.id, p.body FROM plan_documents p
         WHERE p.conversation_id = $1 ORDER BY p.version DESC LIMIT 1
       ) latest ON latest.body = a.payload->>'plan'
       WHERE r.conversation_id = $1 AND a.status = 'pending'`,
      [conversationId],
    ),
    planDraft(db, conversationId),
  ]);
  return {
    saved: saved.rows.map((row) => ({ messageId: row.message_id, version: row.version })),
    lines: planLines(lines.rows),
    planned: planned.rows.map((row) => row.run_id),
    onCards: draft
      ? []
      : onCards.rows.map((row) => ({ approvalId: row.approval_id, documentId: row.document_id })),
    inPlanMode: inPlanMode.rows
      .filter((row) => agentHoldsThePlan(row.provider))
      .map((row) => row.run_id),
  };
}
