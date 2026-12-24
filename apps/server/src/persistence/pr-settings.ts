import type { PrGoals, PrGoalEdit } from '@spark-outpost/contracts';
import type { Queryable } from './db.ts';

export interface PrFollowUpSettings {
  enabled: boolean;
  fixChecks: boolean;
  handleReviews: boolean;
  reply: boolean;
  ask: boolean;
  bots: ReadonlySet<string>;
  goals: PrGoals;
}

interface PrSettingsRow {
  pr_ready_for_review: boolean;
  pr_follow_up: boolean;
  pr_follow_up_checks: boolean;
  pr_follow_up_reviews: boolean;
  pr_follow_up_replies: boolean;
  pr_follow_up_ask: boolean;
  pr_follow_up_bots: string[];
  pr_goals: PrGoals;
}

const DEFAULTS: PrSettingsRow = {
  pr_ready_for_review: true,
  pr_follow_up: true,
  pr_follow_up_checks: true,
  pr_follow_up_reviews: true,
  pr_follow_up_replies: true,
  pr_follow_up_ask: false,
  pr_follow_up_bots: [],
  pr_goals: {},
};

async function prSettingsRow(db: Queryable, workspaceId: string): Promise<PrSettingsRow> {
  const { rows } = await db.query<PrSettingsRow>(
    `SELECT pr_ready_for_review, pr_follow_up, pr_follow_up_checks, pr_follow_up_reviews,
       pr_follow_up_replies, pr_follow_up_ask, pr_follow_up_bots, pr_goals
     FROM profiles WHERE workspace_id = $1`,
    [workspaceId],
  );
  return rows[0] ?? DEFAULTS;
}

export async function opensDraftPullRequests(db: Queryable, workspaceId: string): Promise<boolean> {
  return !(await prSettingsRow(db, workspaceId)).pr_ready_for_review;
}

export async function prFollowUpSettings(
  db: Queryable,
  workspaceId: string,
): Promise<PrFollowUpSettings> {
  const row = await prSettingsRow(db, workspaceId);
  return {
    enabled: row.pr_follow_up,
    fixChecks: row.pr_follow_up_checks,
    handleReviews: row.pr_follow_up_reviews,
    reply: row.pr_follow_up_replies,
    ask: row.pr_follow_up_ask,
    goals: row.pr_goals,
    bots: new Set(row.pr_follow_up_bots.map((login) => login.toLowerCase())),
  };
}

export async function saveGoal(
  db: Queryable,
  workspaceId: string,
  edit: PrGoalEdit | undefined,
  botsChanged: boolean,
) {
  await db.query(
    `WITH changed AS (
   UPDATE profiles SET pr_goals=CASE WHEN $2::text IS NULL THEN pr_goals
     WHEN $3::jsonb IS NULL THEN pr_goals - $2 ELSE jsonb_set(pr_goals,ARRAY[$2],$3) END
   WHERE workspace_id=$1 RETURNING pr_goals
 ), affected AS (
   SELECT id,lower(host||'/'||owner||'/'||repo) AS slug,number FROM pr_watches
   WHERE workspace_id=$1 AND pr_state IN ('open','closed')
 )
 UPDATE pr_watches w SET goal_generation=w.goal_generation+1,clean_since=NULL,clean_head_sha=NULL,details=w.details-'goal',
    next_poll_at=now(),updated_at=now()
 FROM affected a,changed p WHERE w.id=a.id
 AND ($2=a.slug||'#'||a.number OR ($2=a.slug AND NOT p.pr_goals ? (a.slug||'#'||a.number))
 OR ($4 AND p.pr_goals ?| ARRAY[a.slug,a.slug||'#'||a.number]))`,
    [workspaceId, edit?.target ?? null, edit?.goal ? JSON.stringify(edit.goal) : null, botsChanged],
  );
}

export class GoalChanged extends Error {}
export async function requireCurrentGoal(
  db: Queryable,
  watch: { id: string; goalGeneration?: string; rounds?: number },
) {
  const result = await db.query(
    'SELECT 1 FROM pr_watches WHERE id=$1 AND goal_generation=$2 AND ($3::int IS NULL OR rounds=$3) FOR UPDATE',
    [watch.id, watch.goalGeneration ?? '0', watch.rounds ?? null],
  );
  if (!result.rowCount) throw new GoalChanged('Follow-up goal changed. Rechecking.');
}
