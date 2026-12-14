import {
  MEMORY_REVIEW_CHANGES_PER_DAY,
  MEMORY_SUGGESTIONS_PENDING_MAX,
  MEMORY_SUGGESTION_EVIDENCE_MAX,
  memoryLearnedText,
  memoryLineKey,
  memoryLineProblem,
  memoryLineText,
} from '@spark-outpost/contracts';
import { withTransaction, type Db, type Queryable } from '../../persistence/db.ts';
import { newId } from '../../persistence/ids.ts';
import {
  lockMemoryReview,
  memoryReviewSetting,
  reviewOfDay,
  reviewState,
} from '../../persistence/memory-review.ts';
import { loosensSafety } from '../../suggestions/loosens.ts';
import { nominated } from '../learned/classify.ts';
import { startLearning, type Learning } from '../learned/learn.ts';
import { looksSecret } from '../line-text.ts';
import { loadSuppressions, suppressionHash, type Suppressions } from './suppress.ts';
import { sweepSuggestions } from './sweep.ts';
import { oneTimeRequest } from './wording.ts';

const PAGE = 500;
const OVERLAP_MS = 10 * 60_000;

interface HabitRow {
  id: string;
  text: string;
  created_at: Date;
  message_id: string;
  spark_id: string | null;
  typed: string;
  typed_at: Date;
  project_id: string | null;
  recorded: boolean;
}

interface Cursor {
  at: Date | null;
  id: string | null;
}

const HABITS = `WITH typed AS (
  SELECT k.id, k.text, date_trunc('milliseconds', k.created_at) AS created_at, k.message_id,
    c.teammate_id AS linked, c.spark_deleted_at AS gone_at, m.created_at AS typed_at,
    m.content AS typed,
    (SELECT cp.project_id FROM conversation_projects cp
     WHERE cp.conversation_id = c.id ORDER BY cp.position LIMIT 1) AS project_id,
    EXISTS (SELECT 1 FROM projects p WHERE p.camp_conversation_id = c.id) AS camp,
    r.acting_teammate_id AS acting, j.spark AS job_spark, j.sparks AS job_sparks
  FROM chat_review_habits k
  JOIN conversations c ON c.id = k.conversation_id
  JOIN messages m ON m.id = k.message_id
  LEFT JOIN LATERAL (
    SELECT r.id, r.acting_teammate_id FROM runs r
    WHERE r.user_message_id = m.id AND r.parent_run_id IS NULL
    ORDER BY r.created_at LIMIT 1
  ) r ON true
  LEFT JOIN LATERAL (
    SELECT min(j.route->'spark'->>'id') AS spark,
      count(DISTINCT j.route->'spark'->>'id')::int AS sparks
    FROM runs j WHERE j.parent_run_id = r.id AND j.role = 'spark'
  ) j ON true
  WHERE k.workspace_id = $1 AND m.created_at >= $2
    AND c.kind = 'chat' AND c.session_type = 'chat' AND c.archived_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.assistant_conversation_id = c.id)
    AND NOT EXISTS (
      SELECT 1 FROM runs o JOIN memory_operations x ON x.run_id = o.id
      WHERE o.user_message_id = m.id)
    AND ($3::timestamptz IS NULL OR date_trunc('milliseconds', k.created_at) > $3
      OR (date_trunc('milliseconds', k.created_at) = $3 AND $4::uuid IS NOT NULL AND k.id > $4))
), placed AS (
  SELECT y.*, CASE
      WHEN y.job_sparks = 1 THEN y.job_spark::uuid
      WHEN y.acting IS NOT NULL THEN y.acting
      WHEN NOT y.camp THEN y.linked
    END AS wanted
  FROM typed y
  WHERE NOT (y.camp AND y.acting IS NULL AND y.job_sparks IS DISTINCT FROM 1)
)
SELECT p.id, p.text, p.created_at, p.message_id, t.id AS spark_id, p.typed, p.typed_at,
  p.project_id, (p.job_sparks = 1 OR p.acting IS NOT NULL) AS recorded
FROM placed p LEFT JOIN teammates t ON t.id = p.wanted AND t.workspace_id = $1
WHERE CASE WHEN p.wanted IS NULL THEN p.gone_at IS NULL OR p.typed_at > p.gone_at
  ELSE t.id IS NOT NULL END
ORDER BY p.created_at, p.id LIMIT $5`;

async function habitsAfter(
  db: Queryable,
  workspaceId: string,
  since: Date,
  cursor: Cursor,
): Promise<HabitRow[]> {
  const { rows } = await db.query<HabitRow>(HABITS, [
    workspaceId,
    since,
    cursor.at,
    cursor.id,
    PAGE,
  ]);
  return rows;
}

interface OpenSuggestion {
  id: string;
  messages: Set<string>;
}

interface Known {
  open: Map<string, OpenSuggestion>;
  saved: Set<string>;
  forgotten: Set<string>;
  suppressions: Suppressions;
}

const scoped = (sparkId: string | null, key: string) => `${sparkId ?? ''}|${key}`;

async function loadKnown(db: Queryable, workspaceId: string): Promise<Known> {
  const { rows: open } = await db.query<{
    id: string;
    teammate_id: string | null;
    body_key: string;
    messages: string[] | null;
  }>(
    `SELECT s.id, s.teammate_id, s.body_key,
       (SELECT array_agg(e.message_id::text) FROM memory_suggestion_evidence e
        WHERE e.suggestion_id = s.id) AS messages
     FROM memory_suggestions s WHERE s.workspace_id = $1 AND s.status = 'open'`,
    [workspaceId],
  );
  const { rows: sparkLines } = await db.query<{ teammate_id: string; body_key: string }>(
    'SELECT teammate_id, body_key FROM teammate_memory_lines WHERE workspace_id = $1',
    [workspaceId],
  );
  const { rows: aboutMe } = await db.query<{ text: string }>(
    'SELECT text FROM about_me_lines WHERE workspace_id = $1',
    [workspaceId],
  );
  const { rows: forgotten } = await db.query<{ text_key: string }>(
    'SELECT text_key FROM about_me_forgotten WHERE workspace_id = $1',
    [workspaceId],
  );
  return {
    open: new Map(
      open.map((row) => [
        scoped(row.teammate_id, row.body_key),
        { id: row.id, messages: new Set(row.messages ?? []) },
      ]),
    ),
    saved: new Set([
      ...sparkLines.map((row) => scoped(row.teammate_id, row.body_key)),
      ...aboutMe.map((row) => scoped(null, memoryLineKey(row.text))),
    ]),
    forgotten: new Set(forgotten.map((row) => row.text_key)),
    suppressions: await loadSuppressions(db, workspaceId),
  };
}

function worthKeeping(text: string): string | null {
  if (looksSecret(text) || loosensSafety(text) || oneTimeRequest(text)) return null;
  const body = memoryLineText(text);
  return memoryLineProblem(body) || looksSecret(body) ? null : body;
}

async function cite(db: Queryable, suggestion: OpenSuggestion, habit: HabitRow): Promise<void> {
  if (suggestion.messages.has(habit.message_id)) return;
  if (suggestion.messages.size >= MEMORY_SUGGESTION_EVIDENCE_MAX) return;
  await db.query(
    `INSERT INTO memory_suggestion_evidence (suggestion_id, habit_id, message_id)
     VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
    [suggestion.id, habit.id, habit.message_id],
  );
  suggestion.messages.add(habit.message_id);
}

interface Pass {
  workspaceId: string;
  reviewId: string;
  now: Date;
  known: Known;
  left: number;
  proposed: number;
  learning: Learning | null;
}

async function observed(pass: Pass, habit: HabitRow): Promise<boolean> {
  const { suppressions, forgotten } = pass.known;
  const blocked = (text: string, at: Date) => {
    const key = memoryLineKey(text);
    if (habit.spark_id === null && forgotten.has(key)) return true;
    return suppressions.blocks(
      habit.spark_id,
      suppressionHash(pass.workspaceId, habit.spark_id, key),
      at,
    );
  };
  // A suggestion uses the original wording, a learned line uses the template.
  // Respect both decisions before collecting evidence or offering a suggestion.
  if (blocked(habit.text, habit.created_at)) return true;
  const preference = nominated(habit.text, habit.typed);
  if (!preference) return false;
  const text = memoryLearnedText(preference.category, preference.value);
  if (!text) return false;
  if (blocked(text, habit.typed_at)) return true;
  if (!pass.learning) return false;
  return pass.learning.observe({
    preference,
    text,
    typed: habit.typed,
    typedAt: habit.typed_at,
    messageId: habit.message_id,
    projectId: habit.project_id,
    sparkId: habit.spark_id,
    recorded: habit.recorded,
  });
}

async function learn(db: Queryable, pass: Pass): Promise<void> {
  if (!pass.learning) return;
  const applied = await pass.learning.reconcile(pass.left, pass.reviewId);
  if (applied === 0) return;
  pass.left -= applied;
  await db.query('UPDATE memory_reviews SET applied = applied + $2 WHERE id = $1', [
    pass.reviewId,
    applied,
  ]);
}

type Considered = 'done' | 'spent' | 'full';

async function consider(db: Queryable, pass: Pass, habit: HabitRow): Promise<Considered> {
  if (await observed(pass, habit)) return 'done';
  const body = worthKeeping(habit.text);
  if (body === null) return 'done';
  const { known, workspaceId } = pass;
  const key = memoryLineKey(body);
  const at = scoped(habit.spark_id, key);
  const open = known.open.get(at);
  if (open) {
    await cite(db, open, habit);
    return 'done';
  }
  if (known.saved.has(at)) return 'done';
  if (known.open.size >= MEMORY_SUGGESTIONS_PENDING_MAX) return 'full';
  if (pass.left <= 0) return 'spent';
  const suggestion = { id: newId(), messages: new Set<string>() };
  await db.query(
    `INSERT INTO memory_suggestions (id, workspace_id, review_id, target_kind, teammate_id, body,
       body_key, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      suggestion.id,
      workspaceId,
      pass.reviewId,
      habit.spark_id ? 'spark' : 'about_me',
      habit.spark_id,
      body,
      key,
      pass.now,
    ],
  );
  known.open.set(at, suggestion);
  await cite(db, suggestion, habit);
  pass.left -= 1;
  pass.proposed += 1;
  return 'done';
}

function startOf(through: Date | null): Cursor {
  return { at: through ? new Date(through.getTime() - OVERLAP_MS) : null, id: null };
}

export async function deriveSuggestions(db: Db, workspaceId: string, now: Date): Promise<void> {
  await withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    const setting = await memoryReviewSetting(client, workspaceId);
    if (!setting.enabled || !setting.since) return;
    const state = await reviewState(client, workspaceId);
    const review = state.day ? await reviewOfDay(client, workspaceId, state.day) : null;
    if (!review) return;
    await sweepSuggestions(client, workspaceId, now);
    const known = await loadKnown(client, workspaceId);
    const pass: Pass = {
      workspaceId,
      reviewId: review.id,
      now,
      known,
      left: MEMORY_REVIEW_CHANGES_PER_DAY - review.proposed - review.applied,
      proposed: 0,
      learning: await startLearning(client, workspaceId, now, known),
    };
    await learn(client, pass);
    let cursor = startOf(state.habitsThrough);
    let through = state.habitsThrough;
    let waitingForRoom = false;
    for (let spent = false; !spent;) {
      const page = await habitsAfter(client, workspaceId, setting.since, cursor);
      for (const habit of page) {
        const considered = await consider(client, pass, habit);
        spent = considered === 'spent';
        if (spent) break;
        cursor = { at: habit.created_at, id: habit.id };
        waitingForRoom ||= considered === 'full';
        if (waitingForRoom) continue;
        if (!through || habit.created_at > through) through = habit.created_at;
      }
      if (page.length < PAGE) break;
    }
    await learn(client, pass);
    await client.query(
      'UPDATE memory_review_state SET habits_through = $2 WHERE workspace_id = $1',
      [workspaceId, through],
    );
    await client.query('UPDATE memory_reviews SET proposed = proposed + $2 WHERE id = $1', [
      review.id,
      pass.proposed,
    ]);
  });
}

export async function rescanSuggestions(db: Queryable, workspaceId: string): Promise<void> {
  await db.query('UPDATE memory_review_state SET habits_through = NULL WHERE workspace_id = $1', [
    workspaceId,
  ]);
}
