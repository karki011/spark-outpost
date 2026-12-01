import {
  SPARK_RUN_STATUS_ORDER,
  sparkRunStatusSchema,
  type SparkRun,
  type SparkRunFilters,
  type SparkRunListQuery,
  type SparkRunListResponse,
  type SparkRunStatus,
  type SparkRunSummaryResponse,
  type Tag,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { containsPattern } from '../persistence/like-pattern.ts';
import { LISTED_RUN, RUN_COLUMNS, RUN_FROM } from './run-rows.ts';
import { toSparkRun, type RunRow } from './run-view.ts';

const SCAN_BATCH = 200;
const NEVER_DERIVED_HERE = new Set(['environment', 'spark']);

interface Sql {
  where: string[];
  params: unknown[];
}

function bind(sql: Sql, value: unknown): string {
  sql.params.push(value);
  return `$${sql.params.length}`;
}

function wayCondition(way: string): string {
  return way === 'tracked' ? 'wi.id IS NOT NULL' : 'wi.id IS NULL';
}

function tagCondition(sql: Sql, tag: Tag): string | null {
  switch (tag.key) {
    case 'provider':
      return `r.provider = ${bind(sql, tag.value)}`;
    case 'model':
      return `COALESCE(r.used_model, r.model) = ${bind(sql, tag.value)}`;
    case 'source':
      return `r.source = ${bind(sql, tag.value)}`;
    case 'way':
      return tag.value === 'tracked' || tag.value === 'plain' ? wayCondition(tag.value) : 'false';
    case 'outcome':
      return null;
    default:
      if (NEVER_DERIVED_HERE.has(tag.key)) return 'false';
      return `EXISTS (SELECT 1 FROM conversation_tags ft WHERE ft.conversation_id = c.id
        AND ft.key = ${bind(sql, tag.key)} AND ft.value = ${bind(sql, tag.value)})`;
  }
}

function filterSql(workspaceId: string, filters: SparkRunFilters): Sql {
  const sql: Sql = { where: [LISTED_RUN], params: [workspaceId] };
  if (filters.way) sql.where.push(wayCondition(filters.way));
  for (const tag of filters.tag ?? []) {
    const condition = tagCondition(sql, tag);
    if (condition) sql.where.push(condition);
  }
  if (filters.project) {
    sql.where.push(`EXISTS (SELECT 1 FROM conversation_projects fp
      WHERE fp.conversation_id = c.id AND fp.project_id = ${bind(sql, filters.project)})`);
  }
  if (filters.q) sql.where.push(`c.title ILIKE ${bind(sql, containsPattern(filters.q))}`);
  if (filters.since) sql.where.push(`r.created_at >= ${bind(sql, filters.since)}`);
  return sql;
}

function wantedStatuses(
  status: SparkRunStatus | undefined,
  filters: SparkRunFilters,
): Set<SparkRunStatus> | null {
  const wanted = (filters.tag ?? [])
    .filter((tag) => tag.key === 'outcome')
    .map((tag) => sparkRunStatusSchema.safeParse(tag.value).data ?? null);
  if (status) wanted.push(status);
  if (wanted.length === 0) return null;
  const first = wanted[0];
  if (first === null || first === undefined || wanted.some((word) => word !== first)) {
    return new Set();
  }
  return new Set([first]);
}

async function scanBatch(
  db: Queryable,
  base: Sql,
  after: string | null,
  limit: number,
): Promise<SparkRun[]> {
  const sql: Sql = { where: [...base.where], params: [...base.params] };
  if (after !== null) {
    sql.where.push(`(r.created_at, r.id) < (
      SELECT cursor_run.created_at, cursor_run.id FROM runs cursor_run
      WHERE cursor_run.id = ${bind(sql, after)})`);
  }
  const { rows } = await db.query<RunRow>(
    `SELECT ${RUN_COLUMNS} ${RUN_FROM}
     WHERE ${sql.where.join(' AND ')}
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT ${bind(sql, limit)}`,
    sql.params,
  );
  return rows.map(toSparkRun);
}

export async function listSparkRuns(
  db: Queryable,
  workspaceId: string,
  query: SparkRunListQuery,
): Promise<SparkRunListResponse> {
  const base = filterSql(workspaceId, query);
  const wanted = wantedStatuses(query.status, query);
  if (wanted?.size === 0) return { runs: [], nextCursor: null };
  const batchSize = wanted ? SCAN_BATCH : query.limit;
  const runs: SparkRun[] = [];
  let after = query.cursor ?? null;
  for (;;) {
    const batch = await scanBatch(db, base, after, batchSize);
    for (const [index, run] of batch.entries()) {
      after = run.id;
      if (wanted && !wanted.has(run.status)) continue;
      runs.push(run);
      if (runs.length === query.limit) {
        const more = index < batch.length - 1 || batch.length === batchSize;
        return { runs, nextCursor: more ? after : null };
      }
    }
    if (batch.length < batchSize) return { runs, nextCursor: null };
  }
}

export async function runsOfChat(db: Queryable, conversationId: string): Promise<SparkRun[]> {
  const { rows } = await db.query<RunRow>(
    `SELECT ${RUN_COLUMNS} ${RUN_FROM}
     WHERE r.conversation_id = $1 AND r.parent_run_id IS NULL
     ORDER BY r.created_at, r.id`,
    [conversationId],
  );
  return rows.map(toSparkRun);
}

export async function sparkRunsByIds(db: Queryable, ids: string[]): Promise<Map<string, SparkRun>> {
  if (ids.length === 0) return new Map();
  const { rows } = await db.query<RunRow>(
    `SELECT ${RUN_COLUMNS} ${RUN_FROM} WHERE r.id = ANY($1::uuid[])`,
    [ids],
  );
  return new Map(rows.map((row) => [row.id, toSparkRun(row)]));
}

export async function sparkRunSummary(
  db: Queryable,
  workspaceId: string,
  filters: SparkRunFilters,
): Promise<SparkRunSummaryResponse> {
  const counts = Object.fromEntries(SPARK_RUN_STATUS_ORDER.map((word) => [word, 0])) as Record<
    SparkRunStatus,
    number
  >;
  const wanted = wantedStatuses(undefined, filters);
  if (wanted?.size === 0) return { counts };
  const base = filterSql(workspaceId, filters);
  let after: string | null = null;
  for (;;) {
    const batch = await scanBatch(db, base, after, SCAN_BATCH);
    for (const run of batch) {
      after = run.id;
      if (!wanted || wanted.has(run.status)) counts[run.status] += 1;
    }
    if (batch.length < SCAN_BATCH) return { counts };
  }
}
