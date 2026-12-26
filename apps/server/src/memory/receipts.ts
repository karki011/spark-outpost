import {
  MEMORY_UNDO_DAYS,
  memoryNoteSchema,
  type MemoryCommandResult,
  type MemoryDestination,
  type MemoryNote,
  type MemoryOutcome,
  type MemoryReason,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';

const UNDO_MS = MEMORY_UNDO_DAYS * 24 * 60 * 60 * 1000;

const RECEIPTS = `SELECT o.operation_id, o.input_hash, o.target_kind, o.teammate_id,
    COALESCE(t.name, o.teammate_name) AS teammate_name, p.id AS project_id,
    COALESCE(p.name, o.project_name) AS project_name, o.outcome, o.reason, o.line_id,
    o.line_revision, o.run_id, o.created_at, o.undone_at,
    o.created_at < now() - make_interval(days => ${MEMORY_UNDO_DAYS}) AS expired
  FROM memory_operations o LEFT JOIN teammates t ON t.id = o.teammate_id
    LEFT JOIN projects p ON p.id = o.project_id`;

export interface ReceiptRow {
  operation_id: string;
  input_hash: string;
  target_kind: 'spark' | 'about_me' | 'camp';
  teammate_id: string | null;
  teammate_name: string | null;
  project_id: string | null;
  project_name: string | null;
  outcome: MemoryOutcome;
  reason: MemoryReason | null;
  line_id: string | null;
  line_revision: number | null;
  run_id: string | null;
  created_at: Date;
  undone_at: Date | null;
  expired: boolean;
}

export interface NewReceipt {
  operationId: string;
  inputHash: string;
  target: MemoryDestination;
  outcome: MemoryOutcome;
  reason: MemoryReason | null;
  lineId: string | null;
  lineRevision: number | null;
  conversationId: string | null;
  runId: string | null;
}

export async function lockOperation(
  db: Queryable,
  workspaceId: string,
  operationId: string,
): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    `memory-op:${workspaceId}:${operationId}`,
  ]);
}

export async function findReceipt(
  db: Queryable,
  workspaceId: string,
  operationId: string,
): Promise<ReceiptRow | null> {
  const { rows } = await db.query<ReceiptRow>(
    `${RECEIPTS} WHERE o.workspace_id = $1 AND o.operation_id = $2`,
    [workspaceId, operationId],
  );
  return rows[0] ?? null;
}

export async function insertReceipt(
  db: Queryable,
  workspaceId: string,
  receipt: NewReceipt,
): Promise<void> {
  const { target } = receipt;
  await db.query(
    `INSERT INTO memory_operations
       (workspace_id, operation_id, input_hash, target_kind, teammate_id, teammate_name, outcome,
        reason, line_id, line_revision, conversation_id, run_id, project_id, project_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      workspaceId,
      receipt.operationId,
      receipt.inputHash,
      target.kind,
      target.kind === 'spark' ? target.sparkId : null,
      target.kind === 'spark' ? target.name : null,
      receipt.outcome,
      receipt.reason,
      receipt.lineId,
      receipt.lineRevision,
      receipt.conversationId,
      receipt.runId,
      target.kind === 'camp' ? target.campId : null,
      target.kind === 'camp' ? target.name : null,
    ],
  );
}

export async function markUndone(
  db: Queryable,
  workspaceId: string,
  operationId: string,
): Promise<void> {
  await db.query(
    'UPDATE memory_operations SET undone_at = now() WHERE workspace_id = $1 AND operation_id = $2',
    [workspaceId, operationId],
  );
}

function destinationOf(row: ReceiptRow): MemoryDestination {
  if (row.target_kind === 'about_me') return { kind: 'about_me' };
  if (row.target_kind === 'camp') {
    return { kind: 'camp', campId: row.project_id, name: row.project_name };
  }
  return { kind: 'spark', sparkId: row.teammate_id, name: row.teammate_name };
}

function undoUntil(row: ReceiptRow): string | null {
  const undoable = row.outcome === 'added' || row.outcome === 'updated';
  if (!undoable || row.undone_at || row.expired) return null;
  return new Date(row.created_at.getTime() + UNDO_MS).toISOString();
}

export function resultOf(row: ReceiptRow): MemoryCommandResult {
  return {
    operationId: row.operation_id,
    outcome: row.outcome,
    reason: row.reason,
    target: destinationOf(row),
    lineId: row.line_id,
    undoUntil: undoUntil(row),
    undone: row.undone_at !== null,
  };
}

export async function listMemoryNotes(
  db: Queryable,
  conversationId: string,
): Promise<MemoryNote[]> {
  const { rows } = await db.query<ReceiptRow>(
    `${RECEIPTS}
     WHERE o.conversation_id = $1 AND o.outcome IN ('added', 'duplicate', 'full')
     ORDER BY o.created_at, o.operation_id`,
    [conversationId],
  );
  return rows.flatMap((row) => {
    const note = memoryNoteSchema.safeParse({
      operationId: row.operation_id,
      runId: row.run_id,
      at: row.created_at.toISOString(),
      outcome: row.outcome,
      target: destinationOf(row),
      lineId: row.line_id,
      undoUntil: undoUntil(row),
      undone: row.undone_at !== null,
    });
    return note.success ? [note.data] : [];
  });
}
