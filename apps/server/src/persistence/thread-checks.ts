import { z } from 'zod';
import {
  checkFindingSchema,
  checkReviewerSchema,
  type CheckFinding,
} from '@spark-outpost/contracts';
import type { CheckRound, CheckState } from '../threads/checks/step.ts';
import type { Queryable } from './db.ts';

export type RoundName = 'check' | 'confirm';

const STALE_PENDING_MINUTES = 10;

interface RoundRow {
  id: string;
  round: RoundName;
  state: CheckState;
  reviewer: unknown;
  findings: unknown;
  reason: string | null;
  fix_run_id: string | null;
}

export interface StoredRound extends CheckRound {
  id: string;
}

export interface NewRound {
  id: string;
  workspaceId: string;
  conversationId: string;
  taskAskId: string;
  round: RoundName;
  reviewer: z.infer<typeof checkReviewerSchema> | null;
  snapshotRef: string | null;
  base: string | null;
}

export interface RoundSettlement {
  state: 'done' | 'failed' | 'skipped';
  findings: readonly CheckFinding[];
  reason: string | null;
  tokens: number | null;
  costUsd: number | null;
}

export interface RunningRound {
  id: string;
  chatId: string | null;
  runStatus: string;
  reply: string;
  taskWaiting: boolean;
}

function toRound(row: RoundRow): StoredRound {
  return {
    id: row.id,
    state: row.state,
    reviewer: checkReviewerSchema
      .nullable()
      .catch(null)
      .parse(row.reviewer ?? null),
    findings: z.array(checkFindingSchema).catch([]).parse(row.findings),
    reason: row.reason,
    fixRunId: row.fix_run_id,
  };
}

export async function roundsOf(
  db: Queryable,
  taskAskId: string,
): Promise<Record<RoundName, StoredRound | null>> {
  const { rows } = await db.query<RoundRow>(
    `SELECT id, round, state, reviewer, findings, reason, fix_run_id
     FROM thread_checks WHERE task_ask_id = $1`,
    [taskAskId],
  );
  const found = (round: RoundName) => {
    const row = rows.find((entry) => entry.round === round);
    return row ? toRound(row) : null;
  };
  return { check: found('check'), confirm: found('confirm') };
}

export async function claimRound(db: Queryable, round: NewRound): Promise<boolean> {
  const { rowCount } = await db.query(
    `INSERT INTO thread_checks
       (id, workspace_id, conversation_id, task_ask_id, round, state, reviewer, snapshot_ref, base)
     VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8)
     ON CONFLICT (task_ask_id, round) DO NOTHING`,
    [
      round.id,
      round.workspaceId,
      round.conversationId,
      round.taskAskId,
      round.round,
      round.reviewer ? JSON.stringify(round.reviewer) : null,
      round.snapshotRef,
      round.base,
    ],
  );
  return rowCount === 1;
}

export async function markRoundRunning(
  db: Queryable,
  id: string,
  run: { runId: string; chatId: string },
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE thread_checks SET state = 'running', run_id = $2, chat_id = $3
     WHERE id = $1 AND state = 'pending'`,
    [id, run.runId, run.chatId],
  );
  return rowCount === 1;
}

export async function settleRound(
  db: Queryable,
  id: string,
  settlement: RoundSettlement,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE thread_checks SET state = $2, findings = $3, reason = $4, tokens = $5,
       cost_usd = $6, finished_at = now()
     WHERE id = $1 AND state IN ('pending', 'running')`,
    [
      id,
      settlement.state,
      JSON.stringify(settlement.findings),
      settlement.reason,
      settlement.tokens,
      settlement.costUsd,
    ],
  );
  return rowCount === 1;
}

export async function markFixSent(db: Queryable, id: string, fixRunId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE thread_checks SET fix_run_id = $2 WHERE id = $1 AND fix_run_id IS NULL`,
    [id, fixRunId],
  );
  return rowCount === 1;
}

export async function endedRounds(db: Queryable): Promise<RunningRound[]> {
  const { rows } = await db.query<{
    id: string;
    chat_id: string | null;
    run_status: string;
    reply: string;
    task_waiting: boolean;
  }>(
    `SELECT k.id, k.chat_id, COALESCE(r.status, 'gone') AS run_status,
       COALESCE(said.final_reply, said.content, '') AS reply,
       COALESCE(a.state = 'waiting', false) AS task_waiting
     FROM thread_checks k
     LEFT JOIN runs r ON r.id = k.run_id
     LEFT JOIN chat_asks a ON a.id = k.task_ask_id
     LEFT JOIN LATERAL (
       SELECT m.content, m.final_reply FROM messages m
       WHERE m.run_id = r.id AND m.role = 'assistant'
       ORDER BY m.created_at DESC, m.id DESC LIMIT 1
     ) said ON true
     WHERE (k.state = 'running'
            AND (r.id IS NULL OR r.status NOT IN ('queued', 'running', 'awaiting_approval')
                 OR COALESCE(a.state <> 'waiting', true)))
        OR (k.state = 'pending'
            AND (k.created_at < now() - make_interval(mins => ${STALE_PENDING_MINUTES})
                 OR COALESCE(a.state <> 'waiting', true)))
     ORDER BY k.created_at, k.id`,
  );
  return rows.map((row) => ({
    id: row.id,
    chatId: row.chat_id,
    runStatus: row.run_status,
    reply: row.reply,
    taskWaiting: row.task_waiting,
  }));
}

export async function usageOfChat(
  db: Queryable,
  chatId: string | null,
): Promise<{ tokens: number | null; costUsd: number | null }> {
  if (!chatId) return { tokens: null, costUsd: null };
  const { rows } = await db.query<{ tokens: string | null; cost: string | null }>(
    `SELECT sum(COALESCE(total_tokens, input_tokens + output_tokens)) AS tokens,
            sum(cost_usd) AS cost
     FROM runs WHERE conversation_id = $1`,
    [chatId],
  );
  const row = rows[0];
  return {
    tokens: row?.tokens == null ? null : Number(row.tokens),
    costUsd: row?.cost == null ? null : Number(row.cost),
  };
}
