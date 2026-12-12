import type { GithubReviewLive, ReviewActivity } from '@spark-outpost/contracts';
import { activityFromEvents, type StepEventRow } from '../../persistence/activity.ts';
import type { Queryable } from '../../persistence/db.ts';

const ACTIVITY_SHOWN = 40;
const TEXT_SHOWN = 60_000;

interface StepRunRow {
  step_id: string;
  run_id: string | null;
  state: string;
  note: string | null;
}

async function stepRuns(db: Queryable, workspaceId: string, reviewId: string) {
  const { rows } = await db.query<StepRunRow>(
    `SELECT s.step_id, s.run_id, s.state, s.note
     FROM github_reviews g
     JOIN workflow_run_steps s ON s.workflow_run_id = g.workflow_run_id
     WHERE g.id = $1 AND g.workspace_id = $2
     ORDER BY s.position, s.step_id`,
    [reviewId, workspaceId],
  );
  return rows;
}

async function stepEvents(db: Queryable, runIds: readonly string[]): Promise<StepEventRow[]> {
  if (runIds.length === 0) return [];
  const { rows } = await db.query<StepEventRow>(
    `SELECT e.run_id, e.type, e.payload->>'stepName' AS name,
            e.payload ? 'subagentRunId' AS subagent,
            e.payload->'metadata'->'spark' AS mark,
            COALESCE((e.payload->>'timestamp')::double precision,
              EXTRACT(EPOCH FROM e.created_at) * 1000) AS at
     FROM run_events e
     WHERE e.run_id = ANY($1::uuid[]) AND e.type IN ('STEP_STARTED', 'STEP_FINISHED')
     ORDER BY e.run_id, e.seq`,
    [runIds],
  );
  return rows;
}

async function textSoFar(db: Queryable, runIds: readonly string[]): Promise<Map<string, string>> {
  if (runIds.length === 0) return new Map();
  const { rows } = await db.query<{ run_id: string; text: string | null }>(
    `SELECT e.run_id, string_agg(e.payload->>'delta', '' ORDER BY e.seq) AS text
     FROM run_events e
     WHERE e.run_id = ANY($1::uuid[]) AND e.type = 'TEXT_MESSAGE_CONTENT'
     GROUP BY e.run_id`,
    [runIds],
  );
  return new Map(rows.map((row) => [row.run_id, row.text ?? '']));
}

export async function reviewLive(
  db: Queryable,
  workspaceId: string,
  reviewId: string,
): Promise<GithubReviewLive> {
  const steps = await stepRuns(db, workspaceId, reviewId);
  const runIds = steps.flatMap((step) => (step.run_id ? [step.run_id] : []));
  const working = steps.flatMap((step) =>
    step.run_id && step.state === 'running' ? [step.run_id] : [],
  );
  const [events, partial] = await Promise.all([stepEvents(db, runIds), textSoFar(db, working)]);
  const activity = activityFromEvents(events);
  const shown = (runId: string | null): ReviewActivity[] =>
    (runId ? (activity[runId] ?? []) : []).slice(-ACTIVITY_SHOWN).map((step) => ({
      name: step.name,
      done: step.done,
      kind: step.toolKind ?? null,
      at: step.startedAt ?? null,
    }));
  const text = steps
    .map((step) => step.note ?? (step.run_id ? (partial.get(step.run_id) ?? '') : ''))
    .filter((part) => part.length > 0)
    .join('\n');
  return {
    steps: steps.map((step) => ({ stepId: step.step_id, activity: shown(step.run_id) })),
    text: text.slice(-TEXT_SHOWN),
  };
}
