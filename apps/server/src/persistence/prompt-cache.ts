import { z } from 'zod';
import type { CacheTtlSeconds, PromptCache } from '@spark-outpost/contracts';
import type { LastCacheWrite } from '../compaction/cold-cache.ts';
import type { RequestUsage } from '../providers/provider.ts';
import {
  buildPromptCache,
  cacheTtlOf,
  contextOf,
  type CacheResume,
  type RunCacheRow,
  type SessionCache,
} from '../usage/prompt-cache.ts';
import type { Queryable } from './db.ts';
import { storedLabel } from './native-terminal-steps.ts';

export interface CacheRequest {
  key: string;
  write: number;
  context: number;
  at: Date;
  model: string | null;
  ttlSeconds: CacheTtlSeconds | null;
}

const NEWER = (column: string) =>
  `CASE WHEN EXCLUDED.last_at >= run_prompt_cache.last_at
     THEN EXCLUDED.${column} ELSE run_prompt_cache.${column} END`;

const MERGE_LATEST = `last_key = ${NEWER('last_key')},
       last_context = ${NEWER('last_context')},
       model = CASE WHEN EXCLUDED.last_at >= run_prompt_cache.last_at
         THEN COALESCE(EXCLUDED.model, run_prompt_cache.model) ELSE run_prompt_cache.model END,
       ttl_seconds = CASE
         WHEN EXCLUDED.model IS NOT NULL AND run_prompt_cache.model IS NOT NULL
              AND EXCLUDED.model <> run_prompt_cache.model
           THEN ${NEWER('ttl_seconds')}
         WHEN EXCLUDED.last_at >= run_prompt_cache.last_at
         THEN COALESCE(EXCLUDED.ttl_seconds, run_prompt_cache.ttl_seconds)
         ELSE COALESCE(run_prompt_cache.ttl_seconds, EXCLUDED.ttl_seconds) END,
       last_at = GREATEST(EXCLUDED.last_at, run_prompt_cache.last_at)`;

export async function recordCacheRequest(
  db: Queryable,
  runId: string,
  request: CacheRequest,
): Promise<void> {
  await db.query(
    `INSERT INTO run_prompt_cache (run_id, first_key, first_write, last_key, last_context, last_at,
       model, ttl_seconds)
     SELECT id, $2, $3, $2, $4, $5, $6, $7 FROM runs WHERE id = $1
     ON CONFLICT (run_id) DO UPDATE SET
       first_write = CASE WHEN run_prompt_cache.first_key = EXCLUDED.first_key
         THEN EXCLUDED.first_write ELSE run_prompt_cache.first_write END,
       ${MERGE_LATEST}`,
    [
      runId,
      storedLabel(request.key),
      request.write,
      request.context,
      request.at,
      request.model === null ? null : storedLabel(request.model),
      request.ttlSeconds,
    ],
  );
}

export function recordRequestUsage(
  db: Queryable,
  runId: string,
  request: RequestUsage,
  at: Date,
): Promise<void> {
  return recordCacheRequest(db, runId, {
    key: request.key,
    write: request.cachedWrite,
    context: contextOf(request),
    at,
    model: request.model,
    ttlSeconds: cacheTtlOf(request.buckets),
  });
}

export async function moveCacheRecord(
  db: Queryable,
  runId: string,
  ownerRunId: string,
): Promise<void> {
  await db.query(
    `INSERT INTO run_prompt_cache (run_id, first_key, first_write, last_key, last_context, last_at,
       model, ttl_seconds)
     SELECT $2, first_key, first_write, last_key, last_context, last_at, model, ttl_seconds
     FROM run_prompt_cache WHERE run_id = $1
     ON CONFLICT (run_id) DO UPDATE SET
       ${MERGE_LATEST}`,
    [runId, ownerRunId],
  );
}

export async function recordSessionCacheTtl(
  db: Queryable,
  sessionId: string,
  ttl: CacheTtlSeconds,
): Promise<void> {
  await db.query('UPDATE native_terminal_sessions SET cache_ttl_seconds = $2 WHERE id = $1', [
    sessionId,
    ttl,
  ]);
}

export async function recordCacheResume(
  db: Queryable,
  sessionId: string,
  resume: CacheResume,
): Promise<void> {
  await db.query('UPDATE native_terminal_sessions SET cache_resume = $2::jsonb WHERE id = $1', [
    sessionId,
    JSON.stringify(resume),
  ]);
}

export interface LongWrite {
  model: string;
  tokens: number;
}

export async function recordLongWrites(
  db: Queryable,
  runId: string,
  writes: readonly LongWrite[],
): Promise<boolean> {
  let changed = false;
  for (const write of writes) {
    const { rowCount } = await db.query(
      `INSERT INTO native_terminal_long_writes (run_id, model, tokens)
       SELECT id, $2, $3 FROM runs WHERE id = $1
       ON CONFLICT (run_id, model) DO UPDATE SET tokens = EXCLUDED.tokens
       WHERE native_terminal_long_writes.tokens <> EXCLUDED.tokens`,
      [runId, storedLabel(write.model), write.tokens],
    );
    if ((rowCount ?? 0) > 0) changed = true;
  }
  return changed;
}

export async function longWritesByModel(
  db: Queryable,
  runId: string,
): Promise<Map<string, number>> {
  const { rows } = await db.query<{ model: string; tokens: number }>(
    'SELECT model, tokens FROM native_terminal_long_writes WHERE run_id = $1',
    [runId],
  );
  return new Map(rows.map((row) => [row.model, row.tokens]));
}

interface CacheRow {
  run_id: string;
  provider: string;
  model: string | null;
  first_write: number;
  last_context: number;
  last_at: Date;
  ttl_seconds: CacheTtlSeconds | null;
}

interface SessionRow {
  provider: string;
  model: string | null;
  cache_ttl_seconds: CacheTtlSeconds | null;
  cache_resume: unknown;
}

const count = z.number().int().nonnegative();
const resumeSchema = z.object({
  at: z.number().int().positive(),
  secondsSince: count.nullable(),
  contextTokens: count,
  likelyExpired: z.boolean().nullable(),
  estimatedWriteUsd: z.number().nonnegative().nullable(),
});

function sessionCache(row: SessionRow | undefined): SessionCache | null {
  if (!row) return null;
  return {
    provider: row.provider,
    model: row.model,
    ttlSeconds: row.cache_ttl_seconds,
    resume: resumeSchema.safeParse(row.cache_resume).data ?? null,
  };
}

const CACHE_TURNS = `SELECT r.id AS run_id, r.created_at, r.status, r.provider, r.model AS requested_model,
    COALESCE(p.model, r.used_model, r.model) AS model,
    p.first_write, p.last_context, p.last_at, p.ttl_seconds,
    EXISTS (SELECT 1 FROM compactions c WHERE c.run_id = r.id AND c.method = 'agent-auto'
      AND (c.agent_key IS NULL OR c.agent_key = concat_ws(':', 'chat', r.provider, r.acp_agent_id))
      AND c.created_at >= p.last_at) AS compacted
  FROM runs r LEFT JOIN run_prompt_cache p ON p.run_id = r.id
  WHERE r.conversation_id = $1 AND r.parent_run_id IS NULL`;

type CacheTurn = { status: string; compacted: boolean; requested_model: string | null } & (
  CacheRow | { last_at: null }
);

const LOOKBACK = 32;

function sameSelection(
  previous: CacheRow & { requested_model: string | null },
  requested: string | null,
): boolean {
  return (
    previous.requested_model === requested ||
    (previous.requested_model === null && requested === previous.model)
  );
}

function latestEvidence(turns: CacheTurn[]): CacheRow | null {
  const latest = turns[0];
  if (!latest?.last_at || latest.compacted || latest.status !== 'succeeded') return null;
  const recent = turns.slice(1, LOOKBACK);
  if (recent.some((turn) => turn.last_at && turn.last_at > latest.last_at)) return null;
  if (latest.ttl_seconds !== null || !latest.model) return latest;
  for (const turn of recent) {
    if (
      !turn.last_at ||
      turn.compacted ||
      turn.status !== 'succeeded' ||
      turn.provider !== latest.provider ||
      !sameSelection(turn, latest.requested_model) ||
      turn.model !== latest.model
    )
      break;
    if (turn.ttl_seconds !== null) return { ...latest, ttl_seconds: turn.ttl_seconds };
  }
  return latest;
}

export async function promptCacheFor(db: Queryable, conversationId: string): Promise<PromptCache> {
  const [cache, session, working] = await Promise.all([
    db.query<CacheTurn>(`${CACHE_TURNS} ORDER BY r.created_at DESC, r.id DESC`, [conversationId]),
    db.query<SessionRow>(
      `SELECT s.provider, (SELECT COALESCE(r.used_model, r.model) FROM runs r
           WHERE r.conversation_id = s.conversation_id ORDER BY r.created_at DESC LIMIT 1) AS model,
         s.cache_ttl_seconds, s.cache_resume
       FROM native_terminal_sessions s WHERE s.conversation_id = $1`,
      [conversationId],
    ),
    db.query<{ working: number }>(
      `SELECT count(*)::int AS working FROM native_terminal_mod_turns m
       WHERE m.agent_id IS NOT NULL AND m.started_at IS NOT NULL AND m.duration_ms IS NULL
         AND m.run_id = (SELECT r.id FROM runs r WHERE r.conversation_id = $1
           AND r.parent_run_id IS NULL ORDER BY r.created_at DESC LIMIT 1)`,
      [conversationId],
    ),
  ]);
  const native = sessionCache(session.rows[0]);
  const latest = native ? null : latestEvidence(cache.rows);
  const rows: RunCacheRow[] = [];
  for (const row of cache.rows.reverse()) {
    if (!row.last_at) continue;
    rows.push({
      runId: row.run_id,
      provider: row.provider,
      model: row.model,
      firstWrite: row.first_write,
      lastContext: row.last_context,
      lastAt: row.last_at,
      ttlSeconds: row.ttl_seconds,
    });
  }
  const result = buildPromptCache(rows, native, working.rows[0]?.working ?? 0);
  if (native) return result;
  if (!latest) return { ...result, last: null };
  if (!result.last || result.last.ttlSeconds === latest.ttl_seconds) return result;
  return { ...result, last: { ...result.last, ttlSeconds: null, rewriteUsd: null } };
}

export async function lastCacheWrite(
  db: Queryable,
  conversationId: string,
  provider: string,
  currentRunId: string,
): Promise<LastCacheWrite | null> {
  const { rows } = await db.query<CacheTurn & { current_model: string | null }>(
    `WITH recent AS (
       ${CACHE_TURNS} AND r.id <> $2 AND r.status <> 'queued'
       ORDER BY r.created_at DESC, r.id DESC LIMIT $3
     )
     SELECT recent.*, active.model AS current_model FROM recent
     JOIN runs active ON active.id = $2 AND active.conversation_id = $1
     ORDER BY recent.created_at DESC, recent.run_id DESC`,
    [conversationId, currentRunId, LOOKBACK],
  );
  const previous = rows[0];
  if (!previous?.last_at || !sameSelection(previous, previous.current_model)) return null;
  const row = latestEvidence(rows);
  if (!row || row.provider !== provider) return null;
  return {
    provider: row.provider,
    model: row.model,
    lastAt: row.last_at,
    lastContext: row.last_context,
    ttlSeconds: row.ttl_seconds,
  };
}
