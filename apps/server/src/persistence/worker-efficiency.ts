import type { AnalyticsWindow, WorkerEfficiency } from '@spark-outpost/contracts';
import { WINDOW_FILTER, windowParams } from './analytics-window.ts';
import type { Queryable } from './db.ts';

export async function workerEfficiency(
  db: Queryable,
  workspaceId: string,
  window: AnalyticsWindow,
) {
  const { rows } = await db.query<WorkerEfficiency>(
    `
WITH workers AS (
 SELECT r.provider,coalesce(nullif(r.model,'default'),r.used_model,'default') model,
 coalesce(t.started_with#>>'{routing,tier}','unrated') tier,
 coalesce(t.started_with#>>'{routing,purpose}','other') purpose,
 r.duration_ms,r.cost_usd,r.status,
 CASE WHEN r.status='failed' OR o.verdict='bad' OR r.reverted_at IS NOT NULL
 OR t.report->>'result' IN ('blocked','partial') OR t.report#>>'{check,verdict}'='open'
 OR EXISTS(SELECT 1 FROM outcome_signals s WHERE s.run_id=r.id AND s.kind IN ('reverted','correction','re_ask'))
 THEN false
 WHEN o.verdict='good' OR t.report#>>'{check,verdict}' IN ('passed','fixed') THEN true END passed,
 EXISTS(SELECT 1 FROM runs x WHERE x.continues_run_id=r.id AND x.provider=r.provider) retried,
 EXISTS(SELECT 1 FROM runs x WHERE x.continues_run_id=r.id AND x.provider<>r.provider) handed
 FROM threads t JOIN conversations c ON c.id=t.conversation_id
 JOIN LATERAL (SELECT * FROM runs a WHERE a.conversation_id=c.id AND a.parent_run_id IS NULL AND a.source='chat' ORDER BY a.created_at,a.id LIMIT 1) r ON true
 LEFT JOIN task_outcomes o ON o.run_id=r.id
 WHERE c.workspace_id=$1 AND r.status IN ('succeeded','failed') AND r.provider IS NOT NULL
 AND ${WINDOW_FILTER}
)
SELECT provider,model,tier,purpose,count(*)::int tasks,
count(*) FILTER(WHERE status='succeeded')::int finished,
count(passed)::int rated,count(*) FILTER(WHERE passed)::int passed,
count(duration_ms)::int timed,round(avg(duration_ms))::int "meanMs",avg(cost_usd)::float8 "meanUsd",count(cost_usd)::int priced,
count(*) FILTER(WHERE retried)::int retries,count(*) FILTER(WHERE handed)::int handoffs
FROM workers GROUP BY provider,model,tier,purpose ORDER BY tasks DESC,provider,model,tier,purpose
`,
    windowParams(workspaceId, window),
  );
  return rows;
}
