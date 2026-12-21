import { z } from 'zod';
import {
  checkFindingSchema,
  checkReviewerSchema,
  type CheckFinding,
} from '@spark-outpost/contracts';
import type { CheckRound, CheckState } from '../threads/checks/step.ts';
import type { Queryable } from './db.ts';
import { notifyThreadsChanged } from './threads.ts';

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

async function announce(db: Queryable, rows: readonly { conversation_id: string }[]) {
  const threadId = rows[0]?.conversation_id;
  if (!threadId) return false;
  const { rows: parents } = await db.query<{ parent: string | null }>(
    'SELECT parent_conversation_id AS parent FROM threads WHERE conversation_id = $1',
    [threadId],
  );
  await notifyThreadsChanged(db, threadId);
  if (parents[0]?.parent) await notifyThreadsChanged(db, parents[0].parent);
  return true;
}

export async function claimRound(db: Queryable, round: NewRound): Promise<boolean> {
  const { rows } = await db.query<{ conversation_id: string }>(
    `INSERT INTO thread_checks
       (id, workspace_id, conversation_id, task_ask_id, round, state, reviewer, snapshot_ref, base)
     VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8)
     ON CONFLICT (task_ask_id, round) DO NOTHING RETURNING conversation_id`,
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
  return announce(db, rows);
}

export async function markRoundRunning(
  db: Queryable,
  id: string,
  run: { runId: string; chatId: string },
): Promise<boolean> {
  const { rows } = await db.query<{ conversation_id: string }>(
    `UPDATE thread_checks SET state = 'running', run_id = $2, chat_id = $3
     WHERE id = $1 AND state = 'pending' RETURNING conversation_id`,
    [id, run.runId, run.chatId],
  );
  return announce(db, rows);
}

export async function settleRound(
  db: Queryable,
  id: string,
  settlement: RoundSettlement,
): Promise<boolean> {
  const { rows } = await db.query<{ conversation_id: string }>(
    `UPDATE thread_checks SET state = $2, findings = $3, reason = $4, tokens = $5,
       cost_usd = $6, finished_at = now()
     WHERE id = $1 AND state IN ('pending', 'running') RETURNING conversation_id`,
    [
      id,
      settlement.state,
      JSON.stringify(settlement.findings),
      settlement.reason,
      settlement.tokens,
      settlement.costUsd,
    ],
  );
  return announce(db, rows);
}

export async function markFixSent(db: Queryable, id: string, fixRunId: string): Promise<boolean> {
  const { rows } = await db.query<{ conversation_id: string }>(
    `UPDATE thread_checks SET fix_run_id = $2
     WHERE id = $1 AND fix_run_id IS NULL AND reason IS NULL
     RETURNING conversation_id`,
    [id, fixRunId],
  );
  return announce(db, rows);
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

export async function openRoundsOf(
  db: Queryable,
  threadId: string,
): Promise<{ id: string; chatId: string | null }[]> {
  const { rows } = await db.query<{ id: string; chat_id: string | null }>(
    `SELECT k.id, k.chat_id FROM thread_checks k
     JOIN chat_asks a ON a.id = k.task_ask_id AND a.state = 'waiting'
     WHERE k.conversation_id = $1 AND k.state IN ('pending', 'running')`,
    [threadId],
  );
  return rows.map((row) => ({ id: row.id, chatId: row.chat_id }));
}

export async function strayCheckChats(
  db: Queryable,
  branchPrefix: string,
): Promise<{ id: string; workspaceId: string }[]> {
  const { rows } = await db.query<{ id: string; workspace_id: string }>(
    `SELECT DISTINCT c.id, c.workspace_id FROM conversations c
     JOIN chat_worktrees cw ON cw.conversation_id = c.id AND cw.removed_at IS NULL
     WHERE c.kind = 'crew' AND starts_with(cw.branch, $1)
       AND cw.created_at < now() - interval '2 minutes'
       AND NOT EXISTS (
         SELECT 1 FROM thread_checks k
         WHERE k.chat_id = c.id AND k.state IN ('pending', 'running')
       )`,
    [branchPrefix],
  );
  return rows.map((row) => ({ id: row.id, workspaceId: row.workspace_id }));
}

export async function fixBlocker(
  db: Queryable,
  roundId: string,
): Promise<'archived' | 'stale' | null> {
  const { rows } = await db.query<{ archived: boolean; stale: boolean }>(
    `SELECT c.archived_at IS NOT NULL AS archived,
       COALESCE(k.finished_at < now() - make_interval(mins => ${STALE_PENDING_MINUTES}), false) AS stale
     FROM thread_checks k JOIN conversations c ON c.id = k.conversation_id
     WHERE k.id = $1`,
    [roundId],
  );
  const row = rows[0];
  if (row?.archived) return 'archived';
  return row?.stale ? 'stale' : null;
}

export async function holdUnsentFix(
  db: Queryable,
  threadId: string,
  reason: string,
): Promise<boolean> {
  const { rows } = await db.query<{ conversation_id: string }>(
    `UPDATE thread_checks k SET reason = $2
     FROM chat_asks a
     WHERE a.id = k.task_ask_id AND a.state = 'waiting' AND k.conversation_id = $1
       AND k.round = 'check' AND k.state = 'done' AND k.fix_run_id IS NULL
       AND k.reason IS NULL AND k.findings @? '$[*] ? (@.severity == "critical" || @.severity == "high")'
     RETURNING k.conversation_id`,
    [threadId, reason],
  );
  return announce(db, rows);
}

export async function nextCheckDeadline(db: Queryable): Promise<Date | null> {
  const { rows } = await db.query<{ at: Date | null }>(
    `SELECT min(CASE WHEN k.state = 'pending' THEN k.created_at ELSE k.finished_at END
                + make_interval(mins => ${STALE_PENDING_MINUTES})) AS at
     FROM thread_checks k JOIN chat_asks a ON a.id = k.task_ask_id AND a.state = 'waiting'
     WHERE k.state = 'pending'
        OR (k.state = 'done' AND k.round = 'check' AND k.fix_run_id IS NULL AND k.reason IS NULL
            AND k.findings @? '$[*] ? (@.severity == "critical" || @.severity == "high")')`,
  );
  return rows[0]?.at ?? null;
}

export async function chatOfRound(db: Queryable, roundId: string): Promise<string | null> {
  const { rows } = await db.query<{ chat_id: string | null }>(
    'SELECT chat_id FROM thread_checks WHERE id = $1',
    [roundId],
  );
  return rows[0]?.chat_id ?? null;
}
