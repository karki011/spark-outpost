import {
  MEMORY_LEARNED_WORKSPACE_LINES,
  MEMORY_LEARNING_LIMITS,
  type MemoryLearningState,
} from '@spark-outpost/contracts';
import { digestModelFor } from '../../digest/service.ts';
import { withTransaction, type Db } from '../../persistence/db.ts';
import { hiddenRunProvider } from '../../persistence/hidden-run-provider.ts';
import { lockMemoryReview, memoryReviewSetting } from '../../persistence/memory-review.ts';
import { localDay, weekStart } from '../../recap/week.ts';
import { learnedEntries, staleBefore } from './entries.ts';
import { memoryLearningEnabled } from './store.ts';

export class MemoryLearningRefusedError extends Error {}

const NEEDS_SUGGESTIONS = 'Turn on Suggest things to remember first.';
const NEEDS_NOTICE = 'Read what leaves this computer, then turn this on.';

export interface LearningChoice {
  enabled: boolean;
  noticed?: boolean | undefined;
}

export async function setMemoryLearning(
  db: Db,
  workspaceId: string,
  choice: LearningChoice,
): Promise<void> {
  await withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    if (choice.enabled) {
      if (!(await memoryReviewSetting(client, workspaceId)).enabled) {
        throw new MemoryLearningRefusedError(NEEDS_SUGGESTIONS);
      }
      if (choice.noticed !== true) throw new MemoryLearningRefusedError(NEEDS_NOTICE);
    }
    const { rowCount } = await client.query(
      `UPDATE profiles SET memory_learning = $2
       WHERE workspace_id = $1 AND memory_learning IS DISTINCT FROM $2`,
      [workspaceId, choice.enabled],
    );
    if (rowCount !== 1 || !choice.enabled) return;
    await client.query(
      'UPDATE memory_review_state SET habits_through = NULL WHERE workspace_id = $1',
      [workspaceId],
    );
  });
}

export async function consolidateLearned(db: Db, workspaceId: string, now: Date): Promise<void> {
  const week = localDay(weekStart(now));
  await withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    if (!(await memoryLearningEnabled(client, workspaceId))) return;
    const { rowCount } = await client.query(
      `UPDATE memory_review_state SET consolidated_week = $2::date
       WHERE workspace_id = $1 AND (consolidated_week IS NULL OR consolidated_week < $2::date)`,
      [workspaceId, week],
    );
    if (rowCount !== 1) return;
    await client.query(
      `UPDATE memory_learned SET status = 'paused', pause_reason = 'stale', paused_at = $2
       WHERE workspace_id = $1 AND status = 'active' AND last_supported_at <= $3`,
      [workspaceId, now, staleBefore(now)],
    );
  });
}

async function savedLines(db: Db, workspaceId: string): Promise<number> {
  const { rows } = await db.query<{ saved: number }>(
    `SELECT (SELECT count(*) FROM about_me_lines WHERE workspace_id = $1)::int
       + (SELECT count(*) FROM teammate_memory_lines WHERE workspace_id = $1)::int AS saved`,
    [workspaceId],
  );
  return rows[0]?.saved ?? 0;
}

async function reader(db: Db, workspaceId: string) {
  const provider = await hiddenRunProvider(db, workspaceId);
  if (!provider) return { provider: null, model: null };
  const model = await digestModelFor(db, workspaceId, provider);
  return { provider, model: model.label ?? model.model ?? null };
}

export async function memoryLearningState(
  db: Db,
  workspaceId: string,
  now = new Date(),
): Promise<MemoryLearningState> {
  const [setting, enabled, entries, saved, read] = await Promise.all([
    memoryReviewSetting(db, workspaceId),
    memoryLearningEnabled(db, workspaceId),
    learnedEntries(db, workspaceId, now),
    savedLines(db, workspaceId),
    reader(db, workspaceId),
  ]);
  const paused = entries.filter((entry) => entry.paused !== null).length;
  return {
    suggestionsEnabled: setting.enabled,
    enabled,
    ...read,
    limits: MEMORY_LEARNING_LIMITS,
    saved,
    learned: entries.length - paused,
    paused,
    full: entries.length >= MEMORY_LEARNED_WORKSPACE_LINES,
    entries,
  };
}
