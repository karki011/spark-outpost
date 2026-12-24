import { prFollowUpSettings } from '../persistence/pr-settings.ts';
import { GitHubBackoff } from '../ship/github/rate-limit.ts';
import {
  checkTimes,
  type CheckEdit,
  type CheckState,
  type PrCheckResult,
} from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { toTrackedPull, type PullRow, type TrackedPull } from '../persistence/tracked-pulls.ts';
import { notifyAttention } from '../persistence/attention-items.ts';
import { sparkPaused } from '../persistence/spark-pause.ts';
import { connectTo, nowOf, type FollowUpDeps } from '../pr-follow-up/deps.ts';
import { feedbackFor } from '../persistence/pr-watches.ts';
import { isClean, OPEN_FOLLOW_UP_STATES } from './clean.ts';
import { NO_DETAILS } from './details.ts';
import {
  endedPull,
  reopenedPull,
  isRateLimited,
  pollProblemOf,
  readFacts,
  withFacts,
  trackOpenPull,
} from './status.ts';
import { POLL_CHANNEL } from './refresh.ts';

const CHECKS_GRACE_MS = 5 * 60_000;

export function editCheck(
  db: Db,
  workspace: string,
  chat: string,
  id: string,
  edit: CheckEdit & { expectedRemoval?: string | null },
  now = new Date(),
) {
  return withTransaction(db, async (client) => {
    const { rows } = await client.query<PullRow>(
      `SELECT w.* FROM pr_watches w JOIN conversations c ON c.id=w.conversation_id
 WHERE w.workspace_id=$1 AND w.conversation_id=$2 AND w.id=$3 AND c.archived_at IS NULL FOR UPDATE OF w`,
      [workspace, chat, id],
    );
    if (!rows[0]) return false;
    const w = toTrackedPull(rows[0]);
    if (edit.expectedRemoval !== undefined && edit.expectedRemoval !== w.checkRemovedId)
      return false;
    const old = w.checkIn;
    if ((old?.version ?? null) !== edit.version) return false;
    const change = edit.change;
    let state: CheckState | null = null;
    if (change.kind === 'save') {
      const { plan } = change;
      const zone = plan.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
      const next = checkTimes(plan.timing, now, zone)[0] ?? null;
      if (
        w.prState !== 'open' ||
        w.headSha !== plan.head ||
        (next && Date.parse(next) <= now.getTime())
      )
        return false;
      state = {
        ...plan,
        ...(plan.timing.kind === 'checks'
          ? { checksGraceUntil: new Date(now.getTime() + CHECKS_GRACE_MS).toISOString() }
          : {}),
        next,
        zone,
        paused: false,
        finished: false,
        requested: null,
        version: newId(),
      };
    } else if (change.kind !== 'remove') {
      if (!old || old.finished) return false;
      state = { ...old, paused: change.kind === 'pause', requested: null, version: newId() };
      if (!state.paused && (old.timing.kind === 'checks' || old.timing.kind === 'until'))
        state.next = null;
      if (!state.paused && old.timing.kind === 'weekdays')
        state.next = checkTimes(old.timing, now, old.zone)[0] ?? null;
    }
    await client.query('UPDATE pr_watches SET check_in=$2,check_removed_id=$3 WHERE id=$1', [
      id,
      state,
      state ? w.checkRemovedId : newId(),
    ]);
    await client.query(`SELECT notify_change('pull_request', $1, NULL)`, [chat]);
    return true;
  });
}

export async function checkHistory(db: Queryable, chat: string) {
  const { rows } = await db.query<Omit<PrCheckResult, 'at'> & { watch_id: string; at: Date }>(
    `SELECT watch_id,id,message,at,late,quiet FROM
 (SELECT *,row_number() OVER (PARTITION BY watch_id ORDER BY at DESC) AS pos FROM pr_check_results WHERE conversation_id=$1) r WHERE pos<=5 ORDER BY at DESC`,
    [chat],
  );
  return rows.map((row) => ({ ...row, at: row.at.toISOString() }));
}

function outcome(w: TrackedPull, state: CheckState, now: Date) {
  if (w.pollProblem === 'no_access' || w.pollProblem === 'not_connected')
    return 'Could not refresh this PR. Check GitHub permissions and connection in Settings.';
  if (w.pollProblem || w.lastError || !w.headSha)
    return 'Could not refresh GitHub. Check the connection.';
  if (w.headSha !== state.head) return 'Revision changed. Schedule again for the new commit.';
  if (w.prState !== 'open') return 'PR ' + w.prState;
  if (state.timing.kind === 'until') {
    const { condition } = state.timing;
    const passing =
      w.checks === 'passing' && !w.details.checkRuns.some((c) => c.state === 'running');
    if (condition !== 'approved' && !passing) return null;
    if (condition !== 'passing' && w.review !== 'approved') return null;
  }
  if (
    state.timing.kind === 'checks' &&
    (w.checks === 'pending' ||
      (w.checks === 'none' &&
        state.checksGraceUntil &&
        now.getTime() < Date.parse(state.checksGraceUntil)) ||
      w.details.checkRuns.some((c) => c.state === 'running'))
  )
    return null;
  return (
    (w.checks === 'none' ? 'No checks reported' : 'Checks ' + w.checks) +
    ' · ' +
    (w.review === 'approved'
      ? 'Approved'
      : w.review === 'changes_requested'
        ? 'Changes requested'
        : 'No approval yet')
  );
}

async function tick(db: Queryable, w: TrackedPull, now: Date, answered = false) {
  const state = w.checkIn!;
  const at = now.toISOString();
  const due = state.next ? Date.parse(state.next) : now.getTime();
  if (due > now.getTime()) return;
  if (!state.requested || (!answered && now.getTime() - Date.parse(state.requested) >= 120000)) {
    await db.query('SELECT pg_notify($1,$2)', [POLL_CHANNEL, '']);
    state.requested = at;
  } else {
    if (!answered) return;
    const waiting = state.timing.kind === 'until' || state.timing.kind === 'checks';
    const unavailable =
      waiting &&
      w.pollProblem !== 'no_access' &&
      w.pollProblem !== 'not_connected' &&
      (w.pollProblem || w.lastError || !w.headSha);
    const result = unavailable ? null : outcome(w, state, now);
    state.requested = null;
    if (result === null) {
      state.next = new Date(
        Math.min(
          now.getTime() + Math.max(unavailable ? 300000 : 60000, w.intervalSeconds * 1000),
          !unavailable &&
            state.checksGraceUntil &&
            Date.parse(state.checksGraceUntil) > now.getTime()
            ? Date.parse(state.checksGraceUntil)
            : Infinity,
        ),
      ).toISOString();
    } else {
      const message =
        w.owner + '/' + w.repo + ' #' + w.number + ' · ' + state.head.slice(0, 7) + ' · ' + result;
      const repeat =
        state.timing.kind === 'weekdays' && w.prState === 'open' && state.head === w.headSha;
      const { rows } = await db.query<{ message: string }>(
        'SELECT message FROM pr_check_results WHERE watch_id=$1 AND conversation_id=$2 ORDER BY at DESC LIMIT 1',
        [w.id, w.conversationId],
      );
      const quiet = repeat && rows[0]?.message === message && !result.startsWith('Could not');
      await db.query(
        'INSERT INTO pr_check_results(id,watch_id,conversation_id,message,at,late,quiet,lookout) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          newId(),
          w.id,
          w.conversationId,
          message,
          now,
          !waiting && now.getTime() - due > 90000,
          quiet,
          state.lookout,
        ],
      );
      await db.query(
        `DELETE FROM pr_check_results WHERE id IN (
        SELECT id FROM pr_check_results WHERE watch_id=$1 ORDER BY at DESC,id DESC OFFSET 30)`,
        [w.id],
      );
      await db.query(`SELECT notify_change('pull_request', $1, NULL)`, [w.conversationId]);
      if (!quiet) await notifyAttention(db, w.conversationId);
      state.finished = !repeat;
      state.next = repeat ? (checkTimes(state.timing, now, state.zone)[0] ?? null) : null;
      state.version = newId();
    }
  }
  await db.query('UPDATE pr_watches SET check_in=$2 WHERE id=$1', [w.id, state]);
}

export async function checkPullSchedules(db: Db, workspace: string, now: Date) {
  await withTransaction(db, async (client) => {
    const { rows } = await client.query<PullRow>(
      `SELECT w.* FROM pr_watches w JOIN conversations c ON c.id=w.conversation_id
 WHERE w.workspace_id=$1 AND c.archived_at IS NULL AND w.check_in IS NOT NULL
 AND w.check_in->>'paused'='false' AND w.check_in->>'finished'='false'
 AND COALESCE((w.check_in->>'next')::timestamptz,$2::timestamptz)<=$2
 ORDER BY w.id FOR UPDATE OF w SKIP LOCKED`,
      [workspace, now],
    );
    for (const row of rows) await tick(client, toTrackedPull(row), now);
  });
}

export async function readScheduledPull(deps: FollowUpDeps, pull: TrackedPull) {
  if (pull.rateLimitUntil && pull.rateLimitUntil > nowOf(deps)) return;
  if (!pull.checkIn?.requested || (await sparkPaused(deps.db, pull.workspaceId))) return;
  let snapshot: TrackedPull;
  try {
    const { connection, facts } = await readFacts(await connectTo(deps, pull), pull);
    const current = {
      ...withFacts(pull, facts),
      prState: facts.state,
      lastError: null,
      pollProblem: null,
    };
    snapshot = current;
    if (facts.state === 'open' && current.headSha === pull.checkIn.head) {
      const status = await trackOpenPull(
        connection,
        current,
        await prFollowUpSettings(deps.db, pull.workspaceId),
        facts.mergeState,
      );
      const latest = (await readFacts(connection, pull)).facts;
      snapshot = { ...withFacts(status, latest), prState: latest.state };
    }
    if (snapshot.headSha !== pull.checkIn.head) {
      snapshot = {
        ...snapshot,
        checks: 'none',
        review: 'none',
        details: NO_DETAILS,
        failingChecks: [],
      };
    }
  } catch (error) {
    if (isRateLimited(error)) return error instanceof GitHubBackoff ? error : 'rate_limit';
    snapshot = {
      ...pull,
      lastError: 'Could not refresh GitHub.',
      pollProblem: pollProblemOf(error),
    };
  }
  await withTransaction(deps.db, async (client) => {
    const { rows } = await client.query<PullRow>(
      `SELECT w.* FROM pr_watches w JOIN conversations c ON w.conversation_id=c.id
 WHERE w.id=$1 AND w.conversation_id=$2 AND w.check_in=$3 AND c.archived_at IS NULL FOR UPDATE OF w`,
      [pull.id, pull.conversationId, pull.checkIn],
    );
    if (!rows[0] || (await sparkPaused(client, pull.workspaceId))) return;
    const locked = toTrackedPull(rows[0]);
    if (
      locked.goalGeneration !== pull.goalGeneration ||
      locked.headSha !== pull.headSha ||
      locked.lastPolledAt?.getTime() !== pull.lastPolledAt?.getTime()
    )
      return;
    const now = nowOf(deps);
    if (locked.phase === 'fixing' || locked.phase === 'confirming') {
      await tick(client, snapshot, nowOf(deps), true);
      return;
    }
    const lifecycle =
      snapshot.prState === 'open' ? reopenedPull(locked) : endedPull(locked, snapshot.prState);
    const keepClean =
      locked.cleanSince &&
      locked.headSha === snapshot.headSha &&
      isClean(
        { ...snapshot, phase: lifecycle.phase, followUp: locked.followUp },
        (await feedbackFor(client, locked.id, OPEN_FOLLOW_UP_STATES)).length,
      );
    await client.query(
      `UPDATE pr_watches SET checks=$2, review=$3, details=$4, failing_checks=$5,
      head_sha=$6,pr_state=$7,draft=$8,last_error=$9,poll_problem=$10,last_polled_at=$11,
      clean_since=CASE WHEN $14 THEN clean_since END,
      phase=$12,doing=$13,pull_created_at=COALESCE($15,pull_created_at),
      merged_at=COALESCE($16,merged_at),updated_at=now() WHERE id=$1`,
      [
        pull.id,
        snapshot.checks,
        snapshot.review,
        JSON.stringify(snapshot.details),
        JSON.stringify(snapshot.failingChecks),
        snapshot.headSha,
        snapshot.prState,
        snapshot.draft,
        snapshot.lastError,
        snapshot.pollProblem,
        now,
        lifecycle.phase,
        lifecycle.doing,
        !!keepClean,
        snapshot.pullCreatedAt ?? null,
        snapshot.mergedAt ?? null,
      ],
    );
    if (locked.cleanSince && !keepClean) await notifyAttention(client, locked.conversationId);
    await tick(client, snapshot, now, true);
  });
}
