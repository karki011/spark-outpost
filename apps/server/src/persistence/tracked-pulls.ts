import {
  checkState,
  type CheckState,
  type GitHubMethod,
  prTicketSyncSchema,
  type PrChecks,
  type PrFailingCheck,
  type PrOpenedVia,
  type PrPollProblem,
  type PrReview,
  type PrTicketSync,
  type PrWatchPhase,
  type RoundOutcome,
} from '@spark-outpost/contracts';
import { parseDetails, type StoredDetails } from '../pr-tracking/details.ts';
import type { Queryable } from './db.ts';
import { newId } from './ids.ts';
import { roundOutcomesOf } from './round-outcomes.ts';

export const WATCHING_LINE = 'Watching checks and reviews.';
export const TRACKING_LINE = 'Tracking checks and reviews.';

export interface PullAddress {
  host: string;
  owner: string;
  repo: string;
  number: number;
}

export interface TrackTarget extends PullAddress {
  workspaceId: string;
  conversationId: string;
  taskId: string | null;
  url: string;
  branch: string;
  draft?: boolean | undefined;
  via: PrOpenedVia;
  by: string | null;
  runId: string | null;
  outside: boolean;
  followUp: boolean;
  title?: string | null | undefined;
  base?: string | null | undefined;
}

export interface TrackedPull extends PullAddress {
  checkIn?: CheckState | null;
  checkRemovedId?: string | null;
  rateLimitUntil?: Date | null;
  pullCreatedAt?: Date | null;
  mergedAt?: Date | null;
  id: string;
  workspaceId: string;
  conversationId: string;
  taskId: string | null;
  url: string;
  title: string | null;
  branch: string;
  base: string | null;
  outside: boolean;
  followUp: boolean;
  openedVia: PrOpenedVia;
  openedBy: string | null;
  openedRunId: string | null;
  openedAt: Date;
  phase: PrWatchPhase;
  doing: string;
  prState: 'open' | 'merged' | 'closed';
  draft: boolean;
  checks: PrChecks;
  failingChecks: PrFailingCheck[];
  review: PrReview;
  details: StoredDetails;
  statusReason: string | null;
  headSha: string | null;
  additions: number | null;
  deletions: number | null;
  refreshRequested: boolean;
  rounds: number;
  roundRunId: string | null;
  approvalId: string | null;
  requested: boolean;
  knownReviewers: string[];
  quietHead: string | null;
  mergeRoundFor: string | null;
  roundOutcomes: RoundOutcome[];
  intervalSeconds: number;
  nextPollAt: Date;
  goalGeneration?: string;
  gatewayGeneration?: string;
  lastPolledAt: Date | null;
  pollProblem: PrPollProblem | null;
  lastError: string | null;
  ticketSync: PrTicketSync[];
  ticketSyncClaimedAt: Date | null;
  cleanHeadSha: string | null;
  cleanSince: Date | null;
}

export interface PullRow {
  check_in?: unknown;
  check_removed_id?: string | null;
  rate_limit_until?: Date | null;
  pull_created_at?: Date | null;
  merged_at?: Date | null;
  id: string;
  workspace_id: string;
  conversation_id: string;
  task_id: string | null;
  host: string;
  owner: string;
  repo: string;
  number: number;
  url: string;
  title: string | null;
  branch: string;
  base: string | null;
  outside: boolean;
  follow_up: boolean;
  opened_via: PrOpenedVia;
  opened_by: string | null;
  opened_run_id: string | null;
  created_at: Date;
  phase: PrWatchPhase;
  doing: string;
  pr_state: TrackedPull['prState'];
  draft: boolean;
  checks: PrChecks;
  failing_checks: PrFailingCheck[];
  review: PrReview;
  details: unknown;
  status_reason: string | null;
  head_sha: string | null;
  additions: number | null;
  deletions: number | null;
  refresh_requested: boolean;
  rounds: number;
  round_run_id: string | null;
  approval_id: string | null;
  requested: boolean;
  known_reviewers: string[];
  quiet_head: string | null;
  merge_round_for: string | null;
  round_outcomes: unknown;
  interval_seconds: number;
  next_poll_at: Date;
  goal_generation: string;
  gateway_generation: string;
  last_polled_at: Date | null;
  poll_problem: PrPollProblem | null;
  last_error: string | null;
  ticket_sync: unknown;
  ticket_sync_claimed_at: Date | null;
  clean_head_sha: string | null;
  clean_since: Date | null;
}

function parseTicketSync(value: unknown): PrTicketSync[] {
  const parsed = prTicketSyncSchema.array().safeParse(value);
  return parsed.success ? parsed.data : [];
}

export function toTrackedPull(row: PullRow): TrackedPull {
  return {
    checkRemovedId: row.check_removed_id ?? null,
    rateLimitUntil: row.rate_limit_until ?? null,
    pullCreatedAt: row.pull_created_at ?? null,
    mergedAt: row.merged_at ?? null,
    checkIn: row.check_in ? checkState.parse(row.check_in) : null,
    id: row.id,
    workspaceId: row.workspace_id,
    conversationId: row.conversation_id,
    taskId: row.task_id,
    host: row.host,
    owner: row.owner,
    repo: row.repo,
    number: row.number,
    url: row.url,
    title: row.title,
    branch: row.branch,
    base: row.base,
    outside: row.outside,
    followUp: row.follow_up,
    openedVia: row.opened_via,
    openedBy: row.opened_by,
    openedRunId: row.opened_run_id,
    openedAt: row.created_at,
    phase: row.phase,
    doing: row.doing,
    prState: row.pr_state,
    draft: row.draft,
    checks: row.checks,
    failingChecks: row.failing_checks,
    review: row.review,
    details: parseDetails(row.details),
    statusReason: row.status_reason,
    headSha: row.head_sha,
    additions: row.additions,
    deletions: row.deletions,
    refreshRequested: row.refresh_requested,
    rounds: row.rounds,
    roundRunId: row.round_run_id,
    approvalId: row.approval_id,
    requested: row.requested,
    knownReviewers: row.known_reviewers,
    quietHead: row.quiet_head,
    mergeRoundFor: row.merge_round_for,
    roundOutcomes: roundOutcomesOf(row.round_outcomes),
    intervalSeconds: row.interval_seconds,
    nextPollAt: row.next_poll_at,
    goalGeneration: row.goal_generation,
    gatewayGeneration: row.gateway_generation,
    lastPolledAt: row.last_polled_at,
    pollProblem: row.poll_problem,
    lastError: row.last_error,
    ticketSync: parseTicketSync(row.ticket_sync),
    ticketSyncClaimedAt: row.ticket_sync_claimed_at,
    cleanHeadSha: row.clean_head_sha,
    cleanSince: row.clean_since,
  };
}

const PULL_KEY = '(workspace_id, host, lower(owner), lower(repo), number)';

const KEEPS_OPENER = `pr_watches.conversation_id = EXCLUDED.conversation_id
  AND pr_watches.opened_via IN ('ship', 'agent')`;

const ADOPT = `ON CONFLICT ${PULL_KEY} DO UPDATE SET
  opened_via = CASE WHEN ${KEEPS_OPENER} THEN pr_watches.opened_via ELSE EXCLUDED.opened_via END,
  opened_by = CASE WHEN ${KEEPS_OPENER} THEN pr_watches.opened_by ELSE EXCLUDED.opened_by END,
  opened_run_id = CASE WHEN ${KEEPS_OPENER} THEN pr_watches.opened_run_id
    ELSE EXCLUDED.opened_run_id END,
  check_removed_id = CASE WHEN pr_watches.conversation_id = EXCLUDED.conversation_id THEN pr_watches.check_removed_id ELSE gen_random_uuid() END,
  check_in = CASE WHEN pr_watches.conversation_id = EXCLUDED.conversation_id THEN pr_watches.check_in END,
  goal_generation = pr_watches.goal_generation + CASE WHEN pr_watches.conversation_id <> EXCLUDED.conversation_id
    OR pr_watches.task_id IS DISTINCT FROM EXCLUDED.task_id THEN 1 ELSE 0 END,
  conversation_id = EXCLUDED.conversation_id, task_id = EXCLUDED.task_id,
  branch = EXCLUDED.branch, url = EXCLUDED.url, outside = EXCLUDED.outside,
  follow_up = EXCLUDED.follow_up, next_poll_at = now(), updated_at = now()`;

const ADOPT_OWN = `${ADOPT} WHERE pr_watches.conversation_id = EXCLUDED.conversation_id`;

const KEEP = `ON CONFLICT ${PULL_KEY} DO NOTHING`;

const ON_CONFLICT: Record<PrOpenedVia, string> = {
  ship: ADOPT,
  adopted: ADOPT,
  agent: ADOPT_OWN,
  terminal: KEEP,
  discovery: KEEP,
  linked: KEEP,
};

export interface Tracked {
  pull: TrackedPull;
  created: boolean;
}

export async function findTrackedPull(
  db: Queryable,
  workspaceId: string,
  address: PullAddress,
): Promise<TrackedPull | null> {
  const { rows } = await db.query<PullRow>(
    `SELECT * FROM pr_watches WHERE workspace_id = $1 AND host = $2 AND lower(owner) = lower($3)
       AND lower(repo) = lower($4) AND number = $5`,
    [workspaceId, address.host, address.owner, address.repo, address.number],
  );
  return rows[0] ? toTrackedPull(rows[0]) : null;
}

export async function trackPull(db: Queryable, target: TrackTarget): Promise<Tracked | null> {
  const { rows } = await db.query<PullRow & { inserted: boolean }>(
    `INSERT INTO pr_watches (id, workspace_id, conversation_id, task_id, host, owner, repo, number,
       url, branch, doing, draft, opened_via, opened_by, opened_run_id, outside, follow_up, title,
       base)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19
     FROM pg_advisory_xact_lock_shared(hashtext('pr-goals:' || $2::uuid::text))
     ${ON_CONFLICT[target.via]}
     RETURNING *, (xmax = 0) AS inserted`,
    [
      newId(),
      target.workspaceId,
      target.conversationId,
      target.taskId,
      target.host,
      target.owner,
      target.repo,
      target.number,
      target.url,
      target.branch,
      target.followUp ? WATCHING_LINE : TRACKING_LINE,
      target.draft ?? false,
      target.via,
      target.by,
      target.runId,
      target.outside,
      target.followUp,
      target.title ?? null,
      target.base ?? null,
    ],
  );
  const row = rows[0];
  return row ? { pull: toTrackedPull(row), created: row.inserted } : null;
}

export async function trackedPullsOf(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
): Promise<TrackedPull[]> {
  const { rows } = await db.query<PullRow>(
    `SELECT * FROM pr_watches WHERE workspace_id = $1 AND conversation_id = $2
     ORDER BY created_at DESC, number DESC`,
    [workspaceId, conversationId],
  );
  return rows.map(toTrackedPull);
}

export interface ThreadPull {
  pull: TrackedPull;
  thread: { id: string; title: string };
}

export async function threadPullsOf(
  db: Queryable,
  workspaceId: string,
  parentConversationId: string,
): Promise<ThreadPull[]> {
  const { rows } = await db.query<PullRow & { thread_title: string }>(
    `SELECT w.*, c.title AS thread_title FROM pr_watches w
     JOIN threads s ON s.conversation_id = w.conversation_id
     JOIN conversations c ON c.id = w.conversation_id
     WHERE w.workspace_id = $1 AND s.parent_conversation_id = $2
     ORDER BY s.position, w.created_at DESC, w.number DESC`,
    [workspaceId, parentConversationId],
  );
  return rows.map((row) => ({
    pull: toTrackedPull(row),
    thread: { id: row.conversation_id, title: row.thread_title },
  }));
}

const STILL_CHECKED = "(phase <> 'done' OR pr_state = 'closed')";

export async function duePulls(db: Queryable, now: Date, limit = 10): Promise<TrackedPull[]> {
  const { rows } = await db.query<PullRow>(
    `SELECT * FROM pr_watches
     WHERE (rate_limit_until IS NULL OR rate_limit_until <= $1)
     AND (((${STILL_CHECKED} OR refresh_requested) AND next_poll_at <= $1)
     OR (check_in IS NOT NULL AND check_in->>'requested' IS NOT NULL AND EXISTS(
       SELECT 1 FROM conversations c LEFT JOIN profiles p ON p.workspace_id=c.workspace_id
       WHERE c.id=pr_watches.conversation_id AND c.archived_at IS NULL AND p.spark_paused_at IS NULL)))
     ORDER BY refresh_requested DESC, next_poll_at LIMIT $2`,
    [now, limit],
  );
  return rows.map(toTrackedPull);
}

export async function savePull(db: Queryable, pull: TrackedPull, retryAt: Date | null = null) {
  const result = await db.query<PullRow>(
    `UPDATE pr_watches SET phase = $2, doing = $3, pr_state = $4, draft = $5, checks = $6,
       head_sha = $7, rounds = $8, round_run_id = $9, approval_id = $10, requested = CASE WHEN goal_generation <> $37 THEN requested ELSE $11 END,
       interval_seconds = $12, gateway_defer_until = GREATEST(gateway_defer_until, $36::timestamptz),
       next_poll_at = CASE
         WHEN goal_generation <> $37 THEN next_poll_at
         WHEN gateway_generation <> $35 AND $22 AND $2 IN ('watching','needs_you')
         THEN LEAST($13::timestamptz, GREATEST(gateway_defer_until, $36::timestamptz, now())) ELSE $13 END, last_polled_at = $14, last_error = $15,
       title = $16, branch = $17, base = $18, failing_checks = $19, review = $20,
       status_reason = $21, follow_up = $22, details = CASE WHEN goal_generation = $37 THEN $23::jsonb ELSE $23::jsonb - 'goal' END, poll_problem = $24, additions = $25,
       deletions = $26, refresh_requested = $27, clean_head_sha = CASE WHEN goal_generation = $37 THEN $28::text END, clean_since = CASE WHEN goal_generation = $37 THEN $29::timestamptz END,
       known_reviewers = $30, quiet_head = $31, merge_round_for = $32,
       pull_created_at = COALESCE($33, pull_created_at), merged_at = COALESCE($34, merged_at),
       updated_at = now()
     WHERE id = $1 AND rounds <= $8 AND conversation_id=$38 AND task_id IS NOT DISTINCT FROM $39 RETURNING *`,
    [
      pull.id,
      pull.phase,
      pull.doing,
      pull.prState,
      pull.draft,
      pull.checks,
      pull.headSha,
      pull.rounds,
      pull.roundRunId,
      pull.approvalId,
      pull.requested,
      pull.intervalSeconds,
      pull.nextPollAt,
      pull.lastPolledAt,
      pull.lastError,
      pull.title,
      pull.branch,
      pull.base,
      JSON.stringify(pull.failingChecks),
      pull.review,
      pull.statusReason,
      pull.followUp,
      JSON.stringify(pull.details),
      pull.pollProblem,
      pull.additions,
      pull.deletions,
      pull.refreshRequested,
      pull.cleanHeadSha,
      pull.cleanSince,
      pull.knownReviewers,
      pull.quietHead,
      pull.mergeRoundFor,
      pull.pullCreatedAt ?? null,
      pull.mergedAt ?? null,
      pull.gatewayGeneration ?? '0',
      retryAt,
      pull.goalGeneration ?? '0',
      pull.conversationId,
      pull.taskId,
    ],
  );
  const row = result.rows[0];
  return row ? toTrackedPull(row) : ((await pullById(db, pull.id)) ?? pull);
}

export async function pollChatPullsNow(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
  staleBefore: Date,
): Promise<number> {
  const { rowCount } = await db.query(
    `UPDATE pr_watches SET next_poll_at = now()
     WHERE workspace_id = $1 AND conversation_id = $2 AND ${STILL_CHECKED} AND next_poll_at > now()
       AND (last_polled_at IS NULL OR last_polled_at <= $3)`,
    [workspaceId, conversationId, staleBefore],
  );
  return rowCount ?? 0;
}

export async function clearPullLimit(
  db: Queryable,
  workspaceId: string,
  host: string,
  method: GitHubMethod,
  appRepos?: readonly string[],
  removed = false,
) {
  await db.query(
    `UPDATE pr_watches SET rate_limit_until=NULL,rate_limit_method=NULL,next_poll_at=now()
    WHERE workspace_id=$1 AND host=$2 AND rate_limit_until IS NOT NULL AND
      (rate_limit_method=$3 OR rate_limit_method IS NULL OR
        ($3='app' AND lower(owner || '/' || repo) = ANY($4::text[])) OR
        ($3='token' AND lower(owner || '/' || repo) <> ALL($4)
          AND (NOT $5 OR rate_limit_method <> 'gh_cli')))`,
    [workspaceId, host, method, appRepos?.map((slug) => slug.toLowerCase()) ?? null, removed],
  );
}

export async function deferPulls(
  db: Queryable,
  workspaceId: string,
  host: string,
  until: Date,
  reason: string,
  method: GitHubMethod | null,
): Promise<void> {
  await db.query(
    `UPDATE pr_watches SET rate_limit_until=$3,rate_limit_method=$5,
       refresh_requested = false, next_poll_at = GREATEST(next_poll_at,$3),
       last_error = CASE WHEN ${STILL_CHECKED} THEN $4 ELSE last_error END,
       poll_problem = CASE WHEN ${STILL_CHECKED} THEN 'rate_limit' ELSE poll_problem END,
       updated_at = now()
     WHERE workspace_id = $1 AND host = $2 AND (rate_limit_until IS NULL OR rate_limit_until < $3)`,
    [workspaceId, host, until, reason, method],
  );
}

export async function requestRefresh(
  db: Queryable,
  workspaceId: string,
  conversationId: string,
  id: string,
): Promise<TrackedPull | null> {
  const { rows } = await db.query<PullRow>(
    `UPDATE pr_watches SET refresh_requested = (rate_limit_until IS NULL OR rate_limit_until <= now()),
       next_poll_at = CASE WHEN rate_limit_until > now() THEN next_poll_at ELSE now() END
     WHERE id = $1 AND workspace_id = $2 AND conversation_id = $3 RETURNING *`,
    [id, workspaceId, conversationId],
  );
  return rows[0] ? toTrackedPull(rows[0]) : null;
}

export async function pullById(db: Queryable, id: string): Promise<TrackedPull | null> {
  const { rows } = await db.query<PullRow>('SELECT * FROM pr_watches WHERE id = $1', [id]);
  return rows[0] ? toTrackedPull(rows[0]) : null;
}
