import type { ChatSuggestion, SuggestionKind } from '@spark-outpost/contracts';
import type { SentChat } from '../suggestions/review-prompt.ts';
import type { NewSuggestion } from '../suggestions/suggest-parse.ts';
import type { SentHabit } from '../suggestions/suggest-prompt.ts';
import { stillWaiting } from './chat-reviews.ts';
import { withTransaction, type Db, type Queryable } from './db.ts';
import { abandonedRun, insertHiddenRun } from './hidden-runs.ts';
import { newId } from './ids.ts';
import { spendReviewBatch } from './memory-review.ts';
import { requestCancel } from './runs.ts';

const STALE_MESSAGE = 'The last look at your chats did not finish. Try again.';

export async function suggestionsEnabled(db: Queryable, workspaceId: string): Promise<boolean> {
  const { rows } = await db.query<{ enabled: boolean }>(
    'SELECT chat_suggestions AS enabled FROM profiles WHERE workspace_id = $1',
    [workspaceId],
  );
  return rows[0]?.enabled ?? false;
}

export async function hasConnectedProvider(db: Queryable, workspaceId: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM provider_connections
     WHERE workspace_id = $1 AND disconnected_at IS NULL LIMIT 1`,
    [workspaceId],
  );
  return rows.length > 0;
}

export async function setSuggestionsEnabled(
  db: Queryable,
  workspaceId: string,
  enabled: boolean,
): Promise<void> {
  await db.query('UPDATE profiles SET chat_suggestions = $2 WHERE workspace_id = $1', [
    workspaceId,
    enabled,
  ]);
}

export async function claimSuggestWeek(
  db: Queryable,
  workspaceId: string,
  weekStartDay: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE profiles SET chat_suggestions_tried_on = $2::date
     WHERE workspace_id = $1
       AND (chat_suggestions_tried_on IS NULL OR chat_suggestions_tried_on < $2::date)`,
    [workspaceId, weekStartDay],
  );
  return rowCount === 1;
}

export async function releaseSuggestWeek(
  db: Queryable,
  workspaceId: string,
  weekStartDay: string,
): Promise<void> {
  await db.query(
    `UPDATE profiles SET chat_suggestions_tried_on = NULL
     WHERE workspace_id = $1 AND chat_suggestions_tried_on = $2::date`,
    [workspaceId, weekStartDay],
  );
}

export type SuggestionStep =
  | {
      step: 'label';
      refresh: boolean;
      sent: SentChat[];
      previewId?: string;
      review?: { day: string; epoch: number };
    }
  | { step: 'suggest'; refresh: boolean; sent: SentHabit[] };

export interface NewSuggestionRun {
  input: SuggestionStep;
  prompt: string;
  provider: string;
  model: string | null;
  modelLabel: string | null;
  effort: string | null;
}

interface RunRow {
  id: string;
  run_id: string | null;
  status: 'running' | 'ready' | 'failed';
  error: string | null;
  created_at: Date;
  finished_at: Date | null;
  provider: string;
  model_label: string | null;
  run_status: string | null;
  run_finished_at: Date | null;
}

function abandoned(row: RunRow, now: Date): boolean {
  return (
    row.status === 'running' &&
    abandonedRun(
      { runStatus: row.run_status, runFinishedAt: row.run_finished_at, createdAt: row.created_at },
      now,
    )
  );
}

const RUN_SELECT = `SELECT x.id, x.run_id, x.status, x.error, x.created_at, x.finished_at,
    x.provider, x.model_label, r.status AS run_status, r.finished_at AS run_finished_at
  FROM chat_suggestion_runs x LEFT JOIN runs r ON r.id = x.run_id`;

async function closeAbandoned(client: Queryable, workspaceId: string): Promise<boolean> {
  const { rows } = await client.query<RunRow>(
    `${RUN_SELECT} WHERE x.workspace_id = $1 AND x.status = 'running'`,
    [workspaceId],
  );
  const now = new Date();
  for (const row of rows.filter((candidate) => abandoned(candidate, now))) {
    await client.query(
      `UPDATE chat_suggestion_runs SET status = 'failed', error = $2, finished_at = now()
       WHERE id = $1 AND status = 'running'`,
      [row.id, STALE_MESSAGE],
    );
    if (!row.run_id) continue;
    await requestCancel(client, row.run_id);
    await client.query(
      `UPDATE jobs SET status = 'done', lease_token = NULL, lease_expires_at = NULL,
         updated_at = now()
       WHERE run_id = $1 AND status = 'queued'`,
      [row.run_id],
    );
    await client.query(
      `UPDATE runs SET status = 'cancelled', finished_at = now()
       WHERE id = $1 AND status = 'queued'`,
      [row.run_id],
    );
  }
  return rows.some((row) => !abandoned(row, now));
}

export async function startSuggestionRun(
  db: Db,
  workspaceId: string,
  run: NewSuggestionRun,
): Promise<string | null> {
  return withTransaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `chat-suggestions:${workspaceId}`,
    ]);
    if (await closeAbandoned(client, workspaceId)) return null;
    if (run.input.step === 'label' && !(await stillWaiting(client, run.input.sent))) return null;
    if (run.input.step === 'label' && run.input.review) {
      if (!(await spendReviewBatch(client, workspaceId, run.input.review))) return null;
    }
    const { conversationId, runId } = await insertHiddenRun(client, workspaceId, {
      title: 'Chat suggestions',
      archived: true,
      prompt: run.prompt,
      provider: run.provider,
      model: run.model,
      effort: run.effort,
    });
    const id = newId();
    await client.query(
      `INSERT INTO chat_suggestion_runs (id, workspace_id, conversation_id, run_id, step, status,
         input, provider, model, model_label)
       VALUES ($1, $2, $3, $4, $5, 'running', $6, $7, $8, $9)`,
      [
        id,
        workspaceId,
        conversationId,
        runId,
        run.input.step,
        JSON.stringify(run.input),
        run.provider,
        run.model,
        run.modelLabel,
      ],
    );
    await client.query(`SELECT pg_notify('jobs', $1)`, [runId]);
    return id;
  });
}

export interface RecordedLabelCost {
  runs: number;
  medianUsd: number;
}

const RECORDED_LABEL_RUNS = 20;

export async function recordedLabelCost(
  db: Queryable,
  workspaceId: string,
  provider: string,
  model: string | null,
): Promise<RecordedLabelCost | null> {
  const { rows } = await db.query<{ runs: number; median: number | null }>(
    `SELECT count(*)::int AS runs,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY recent.cost)::float8 AS median
     FROM (
       SELECT r.cost_usd AS cost FROM chat_suggestion_runs x JOIN runs r ON r.id = x.run_id
       WHERE x.workspace_id = $1 AND x.step = 'label' AND x.status = 'ready'
         AND x.provider = $2 AND x.model IS NOT DISTINCT FROM $3 AND r.cost_usd > 0
       ORDER BY x.created_at DESC LIMIT $4
     ) recent`,
    [workspaceId, provider, model, RECORDED_LABEL_RUNS],
  );
  const row = rows[0];
  return row && row.median !== null ? { runs: row.runs, medianUsd: row.median } : null;
}

export async function isSuggestionRun(db: Queryable, runId: string): Promise<boolean> {
  const { rows } = await db.query('SELECT 1 FROM chat_suggestion_runs WHERE run_id = $1', [runId]);
  return rows.length > 0;
}

export interface RunningStep {
  workspaceId: string;
  input: SuggestionStep;
}

export async function suggestionStepByRun(
  db: Queryable,
  runId: string,
): Promise<RunningStep | null> {
  const { rows } = await db.query<{ workspace_id: string; input: SuggestionStep }>(
    `SELECT workspace_id, input FROM chat_suggestion_runs
     WHERE run_id = $1 AND status = 'running'`,
    [runId],
  );
  const row = rows[0];
  return row ? { workspaceId: row.workspace_id, input: row.input } : null;
}

export async function finishSuggestionRun(
  db: Queryable,
  runId: string,
  error: string | null,
): Promise<void> {
  await db.query(
    `UPDATE chat_suggestion_runs SET status = $2, error = $3, finished_at = now()
     WHERE run_id = $1 AND status = 'running'`,
    [runId, error === null ? 'ready' : 'failed', error],
  );
}

export interface LatestRun {
  running: boolean;
  error: string | null;
  createdAt: Date;
  lastFinished: { provider: string; modelLabel: string | null; finishedAt: Date } | null;
  weekCostUsd: number | null;
  lastSuggestAt: Date | null;
}

export async function latestSuggestionRun(
  db: Queryable,
  workspaceId: string,
  now = new Date(),
): Promise<LatestRun | null> {
  const { rows } = await db.query<RunRow>(
    `${RUN_SELECT} WHERE x.workspace_id = $1 ORDER BY x.created_at DESC LIMIT 1`,
    [workspaceId],
  );
  const latest = rows[0];
  if (!latest) return null;
  const { rows: totals } = await db.query<{
    provider: string | null;
    model_label: string | null;
    finished_at: Date | null;
    week_cost: number | null;
    last_suggest: Date | null;
  }>(
    `SELECT
       (SELECT sum(r.cost_usd)::float8 FROM chat_suggestion_runs x JOIN runs r ON r.id = x.run_id
        WHERE x.workspace_id = $1 AND x.created_at >= $2::timestamptz - interval '7 days')
         AS week_cost,
       (SELECT max(x.created_at) FROM chat_suggestion_runs x
        WHERE x.workspace_id = $1 AND x.step = 'suggest' AND x.status = 'ready') AS last_suggest,
       f.provider, f.model_label, f.finished_at
     FROM (SELECT 1) one LEFT JOIN LATERAL (
       SELECT x.provider, x.model_label, x.finished_at FROM chat_suggestion_runs x
       WHERE x.workspace_id = $1 AND x.status = 'ready' ORDER BY x.finished_at DESC LIMIT 1
     ) f ON true`,
    [workspaceId, now],
  );
  const total = totals[0];
  const stale = abandoned(latest, now);
  return {
    running: latest.status === 'running' && !stale,
    error: stale ? STALE_MESSAGE : latest.status === 'failed' ? latest.error : null,
    createdAt: latest.created_at,
    lastFinished:
      total?.provider && total.finished_at
        ? { provider: total.provider, modelLabel: total.model_label, finishedAt: total.finished_at }
        : null,
    weekCostUsd: total?.week_cost ?? null,
    lastSuggestAt: total?.last_suggest ?? null,
  };
}

export async function habitsSince(
  db: Queryable,
  workspaceId: string,
  since: Date | null,
): Promise<number> {
  const { rows } = await db.query<{ habits: number }>(
    `SELECT count(*)::int AS habits FROM chat_review_habits k
     WHERE k.workspace_id = $1 AND ($2::timestamptz IS NULL OR k.created_at > $2)
       AND NOT EXISTS (SELECT 1 FROM chat_suggestion_habits s WHERE s.habit_id = k.id)`,
    [workspaceId, since],
  );
  return rows[0]?.habits ?? 0;
}

export async function saveSuggestions(
  db: Db,
  workspaceId: string,
  suggestions: readonly NewSuggestion[],
): Promise<void> {
  await withTransaction(db, async (client) => {
    for (const suggestion of suggestions) {
      const id = newId();
      await client.query(
        `INSERT INTO chat_suggestions (id, workspace_id, kind, title, why, text)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, workspaceId, suggestion.kind, suggestion.title, suggestion.why, suggestion.text],
      );
      await client.query(
        `INSERT INTO chat_suggestion_habits (suggestion_id, habit_id)
         SELECT $1, k.id FROM chat_review_habits k
         WHERE k.id = ANY($2::uuid[]) AND k.workspace_id = $3
         ON CONFLICT DO NOTHING`,
        [id, suggestion.habitIds, workspaceId],
      );
    }
  });
}

interface SuggestionRow {
  id: string;
  kind: SuggestionKind;
  title: string;
  why: string;
  text: string;
  created_at: Date;
  habits: number;
  chats: { conversationId: string; title: string }[] | null;
}

export async function openSuggestions(
  db: Queryable,
  workspaceId: string,
): Promise<ChatSuggestion[]> {
  const { rows } = await db.query<SuggestionRow>(
    `SELECT s.id, s.kind, s.title, s.why, s.text, s.created_at,
       (SELECT count(*)::int FROM chat_suggestion_habits a WHERE a.suggestion_id = s.id) AS habits,
       (SELECT jsonb_agg(jsonb_build_object('conversationId', c.id, 'title', c.title)
                ORDER BY c.updated_at DESC)
        FROM conversations c
        WHERE c.id IN (SELECT k.conversation_id FROM chat_suggestion_habits a
          JOIN chat_review_habits k ON k.id = a.habit_id WHERE a.suggestion_id = s.id)) AS chats
     FROM chat_suggestions s
     WHERE s.workspace_id = $1 AND s.status = 'open' ORDER BY s.created_at DESC, s.id`,
    [workspaceId],
  );
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    title: row.title,
    why: row.why,
    text: row.text,
    habits: row.habits,
    chats: row.chats ?? [],
    createdAt: row.created_at.toISOString(),
  }));
}

export async function decideSuggestion(
  db: Queryable,
  workspaceId: string,
  id: string,
  status: 'done' | 'dismissed',
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE chat_suggestions SET status = $3, decided_at = now()
     WHERE workspace_id = $1 AND id = $2 AND status = 'open'`,
    [workspaceId, id, status],
  );
  return rowCount === 1;
}
