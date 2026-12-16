import type { AnalyticsWindow, CacheTtlSeconds } from '@spark-outpost/contracts';
import type { ApprovalFact, InsightTurn } from '../analytics/insight-facts.ts';
import { modelLabel } from '../analytics/facts.ts';
import type { Queryable } from './db.ts';
import { WINDOW_FILTER, windowParams } from './analytics-window.ts';

interface TurnRow {
  acp_version: number | null;
  first_output_ms: number | null;
  id: string;
  conversation_id: string;
  title: string;
  listed: boolean;
  created_at: Date;
  finished_at: Date | null;
  status: string;
  provider: string;
  model: string | null;
  model_label: string | null;
  effort: string | null;
  context_used: number | null;
  context_size: number | null;
  cost_usd: number;
  input_tokens: number | null;
  cached_read_tokens: number | null;
  cached_write_tokens: number | null;
  error: string | null;
  verdict: string | null;
  reverted: boolean | null;
  corrected: boolean | null;
  re_asked: boolean | null;
  first_write: number | null;
  last_context: number | null;
  last_at: Date | null;
  cache_model: string | null;
  ttl_seconds: CacheTtlSeconds | null;
}

const TURNS_SQL = `
SELECT r.acp_version,r.first_output_ms, r.id, r.conversation_id, c.title, c.kind <> 'crew' AS listed, r.created_at, r.finished_at,
  r.status, r.input_tokens, r.cached_read_tokens, r.cached_write_tokens,
  r.provider, COALESCE(r.used_model, r.model) AS model, r.route->>'modelLabel' AS model_label,
  COALESCE(r.used_effort, r.effort) AS effort, r.context_used, r.context_size,
  (COALESCE(r.cost_usd, 0) + COALESCE(crew.cost, 0))::float8 AS cost_usd,
  COALESCE(r.error_details, r.error) AS error,
  o.verdict, sig.reverted, sig.corrected, sig.re_asked,
  p.first_write, p.last_context, p.last_at, p.model AS cache_model, p.ttl_seconds
FROM runs r
JOIN conversations c ON c.id = r.conversation_id
LEFT JOIN task_outcomes o ON o.run_id = r.id
LEFT JOIN run_prompt_cache p ON p.run_id = r.id
LEFT JOIN LATERAL (
  SELECT bool_or(s.kind = 'reverted') AS reverted, bool_or(s.kind = 'correction') AS corrected,
    bool_or(s.kind = 're_ask') AS re_asked
  FROM outcome_signals s WHERE s.run_id = r.id
) sig ON true
LEFT JOIN LATERAL (
  SELECT sum(ch.cost_usd) AS cost FROM runs ch WHERE ch.parent_run_id = r.id
) crew ON true
WHERE c.workspace_id = $1 AND r.parent_run_id IS NULL AND r.role IS DISTINCT FROM 'digest'
  AND ${WINDOW_FILTER}
ORDER BY r.conversation_id, r.created_at, r.id`;

function toTurn(row: TurnRow): InsightTurn {
  const model = row.cache_model ?? row.model;
  return {
    ...(row.acp_version && row.first_output_ms !== null
      ? { latency: { version: row.acp_version, ms: row.first_output_ms } }
      : {}),
    id: row.id,
    conversationId: row.conversation_id,
    title: row.title,
    listed: row.listed,
    at: row.created_at,
    finishedAt: row.finished_at,
    failed: row.status === 'failed',
    provider: row.provider,
    model: row.model,
    modelLabel: modelLabel(row.provider, row.model, row.model_label),
    effort: row.effort,
    contextUsed: row.context_used,
    contextSize: row.context_size,
    costUsd: row.cost_usd,
    inputTokens: row.input_tokens,
    cachedReadTokens: row.cached_read_tokens,
    cachedWriteTokens: row.cached_write_tokens,
    error: row.error,
    bad: row.verdict === 'bad',
    reverted: row.reverted === true,
    corrected: row.corrected === true,
    reAsked: row.re_asked === true,
    cache:
      row.first_write === null || row.last_context === null || row.last_at === null
        ? null
        : {
            firstWrite: row.first_write,
            lastContext: row.last_context,
            lastAt: row.last_at,
            model,
            ttlSeconds: row.ttl_seconds,
          },
  };
}

export async function insightTurns(
  db: Queryable,
  workspaceId: string,
  window: AnalyticsWindow,
): Promise<InsightTurn[]> {
  const { rows } = await db.query<TurnRow>(TURNS_SQL, windowParams(workspaceId, window));
  return rows.map(toTurn);
}

interface ApprovalRow {
  conversation_id: string;
  title: string;
  listed: boolean;
  allowed: boolean;
  wait_ms: number;
}

export async function approvalFacts(
  db: Queryable,
  workspaceId: string,
  window: AnalyticsWindow,
): Promise<ApprovalFact[]> {
  const { rows } = await db.query<ApprovalRow>(
    `SELECT r.conversation_id, c.title, c.kind <> 'crew' AS listed, a.status = 'allowed' AS allowed,
       GREATEST(0, EXTRACT(EPOCH FROM (a.decided_at - a.created_at)) * 1000)::float8 AS wait_ms
     FROM approvals a JOIN runs r ON r.id = a.run_id
     JOIN conversations c ON c.id = r.conversation_id
     WHERE c.workspace_id = $1 AND ${WINDOW_FILTER}
       AND a.decided_by = 'user' AND a.decided_at IS NOT NULL`,
    windowParams(workspaceId, window),
  );
  return rows.map((row) => ({
    conversationId: row.conversation_id,
    title: row.title,
    listed: row.listed,
    allowed: row.allowed,
    waitMs: row.wait_ms,
  }));
}
