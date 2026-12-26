import type { AnalyticsWindow, MemoryImpact } from '@spark-outpost/contracts';
import { windowParams, WINDOW_FILTER } from './analytics-window.ts';
import { TYPED_RUN } from './chat-reviews.ts';
import type { Queryable } from './db.ts';

export interface ImpactFilters {
  sparkId?: string | undefined;
  campId?: string | undefined;
  provider?: string | undefined;
}

type Example = MemoryImpact['examples'][number];

export interface ImpactTurn extends Pick<Example, 'conversationId' | 'title' | 'provider'> {
  at: Date;
  delivery: Omit<Example, 'at' | 'conversationId' | 'title' | 'provider'> | null;
  tracked: boolean;
  segment: string;
  failed: boolean;
  error: string | null;
  corrected: boolean;
  reAsked: boolean;
  reverted: boolean;
  usd: number | null;
  duration: number | null;
  context: number | null;
}

const eligible = `FROM runs r JOIN conversations c ON c.id=r.conversation_id
 WHERE c.workspace_id=$1 AND c.kind='chat' AND c.session_type='chat'
 AND r.parent_run_id IS NULL AND r.role IS DISTINCT FROM 'digest' AND ${TYPED_RUN}
 AND r.finished_at IS NOT NULL AND r.status IN ('succeeded','failed')
 AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.assistant_conversation_id=c.id)`;

const scope = `($5::uuid IS NULL OR r.acting_teammate_id=$5)
 AND ($6::uuid IS NULL OR r.memory_delivery->>'projectId'=$6::uuid::text)
 AND ($7::text IS NULL OR r.provider=$7)`;

function params(workspaceId: string, window: AnalyticsWindow, filters: ImpactFilters) {
  return [...windowParams(workspaceId, window), filters.sparkId, filters.campId, filters.provider];
}

export async function impactSummary(
  db: Queryable,
  workspaceId: string,
  window: AnalyticsWindow,
  filters: ImpactFilters,
) {
  const { rows } = await db.query<
    Pick<MemoryImpact, 'firstDay' | 'library' | 'sparks' | 'camps' | 'providers'>
  >(
    `SELECT
 (SELECT to_char(min(r.created_at) AT TIME ZONE $4,'YYYY-MM-DD') ${eligible} AND ${scope}
 AND (r.memory_delivery->>'chars')::int > 0) AS "firstDay",
 ARRAY(SELECT DISTINCT r.provider ${eligible} ORDER BY r.provider) AS providers,
 ARRAY(SELECT json_build_object('id',id,'name',name) FROM teammates WHERE workspace_id=$1 ORDER BY name,id) AS sparks,
 ARRAY(SELECT json_build_object('id',id,'name',name) FROM projects WHERE workspace_id=$1 ORDER BY name,id) AS camps,
 (SELECT json_build_object(
 'learned',(SELECT count(*) FROM memory_learned WHERE workspace_id=$1 AND status IN ('active','paused')),
 'kept',(SELECT count(*) FROM camp_memory_lines l JOIN projects p ON p.id=l.project_id WHERE p.workspace_id=$1),
 'accepted',count(*) FILTER (WHERE status='accepted'),
 'dismissed',count(*) FILTER (WHERE status='dismissed'))
 FROM memory_suggestions WHERE workspace_id=$1 AND origin='review'
 AND decided_at >= $2::date::timestamp AT TIME ZONE $4
 AND decided_at < ($3::date+1)::timestamp AT TIME ZONE $4) AS library`,
    params(workspaceId, window, filters),
  );
  return rows[0]!;
}

export async function impactTurns(
  db: Queryable,
  workspaceId: string,
  window: AnalyticsWindow,
  filters: ImpactFilters,
) {
  const { rows } = await db.query<ImpactTurn>(
    `WITH sequenced AS (
 SELECT r.id, (${scope}) IS TRUE AS selected,
 count(*) FILTER (WHERE (${scope}) IS NOT TRUE) OVER (
   PARTITION BY r.conversation_id ORDER BY r.created_at,r.id
 ) AS segment
 ${eligible} AND ${WINDOW_FILTER}
 )
 SELECT seq.segment,r.conversation_id AS "conversationId",c.title,r.provider,r.created_at AS at,
 r.memory_delivery AS delivery, r.status='failed' AS failed,
 CASE WHEN r.status='failed' THEN COALESCE(r.error_details,r.error) END AS error,
 EXISTS (SELECT 1 FROM task_outcomes o WHERE o.run_id=r.id) AS tracked,
 EXISTS (SELECT 1 FROM outcome_signals s WHERE s.run_id=r.id AND kind='correction') AS corrected,
 EXISTS (SELECT 1 FROM outcome_signals s WHERE s.run_id=r.id AND kind='re_ask') AS "reAsked",
 EXISTS (SELECT 1 FROM outcome_signals s WHERE s.run_id=r.id AND kind='reverted') AS reverted,
 (r.cost_usd + (SELECT CASE WHEN count(*)=count(ch.cost_usd) THEN COALESCE(sum(ch.cost_usd),0) END
                 FROM runs ch WHERE ch.parent_run_id=r.id))::float8 AS usd, r.context_used AS context,
 EXTRACT(EPOCH FROM (r.finished_at-r.started_at))::float8*1000 AS duration
 FROM sequenced seq JOIN runs r ON r.id=seq.id JOIN conversations c ON c.id=r.conversation_id
 WHERE seq.selected
 ORDER BY r.created_at,r.id`,
    params(workspaceId, window, filters),
  );
  return rows;
}
