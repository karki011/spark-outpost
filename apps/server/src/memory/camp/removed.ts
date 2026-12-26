import { SPARK_MEMORY_MAX_CHARS, SPARK_MEMORY_MAX_LINES } from '@spark-outpost/contracts';
import type { Queryable } from '../../persistence/db.ts';
import { lockMemoryReview } from '../../persistence/memory-review.ts';
import { lockLines, storedLines, usedChars, type StoredLine } from '../line-store.ts';
import { ProjectNotFoundError } from '../../projects/projects.ts';
import {
  moveSuggested,
  parkSuggested,
  retireSavedSuggested,
  returnSuggested,
} from '../suggested/store.ts';
import { campLines, heldCampName } from './lines.ts';

export async function parkCampLines(db: Queryable, campId: string): Promise<void> {
  await db.query('UPDATE camp_memory_lines SET removed_at = now() WHERE project_id = $1', [campId]);
  await parkSuggested(db, campId);
}

function linesThatFit(own: readonly StoredLine[], parked: readonly StoredLine[]): StoredLine[] {
  const kept = [...own];
  return parked.filter((line) => {
    const fits =
      kept.length < SPARK_MEMORY_MAX_LINES &&
      usedChars(kept) + line.body.length <= SPARK_MEMORY_MAX_CHARS &&
      kept.every((entry) => entry.body_key !== line.body_key);
    if (fits) kept.push(line);
    return fits;
  });
}

async function moveLines(
  db: Queryable,
  workspaceId: string,
  removedId: string,
  campId: string,
): Promise<void> {
  await lockMemoryReview(db, workspaceId);
  await lockLines(db, campLines(workspaceId, campId));
  if ((await heldCampName(db, workspaceId, campId)) === null) throw new ProjectNotFoundError();
  const own = await storedLines(db, campLines(workspaceId, campId));
  const { rows } = await db.query<{ id: string }>(
    'SELECT id FROM camp_memory_lines WHERE project_id = $1 AND removed_at IS NOT NULL',
    [removedId],
  );
  const parkedIds = new Set(rows.map((row) => row.id));
  const parked = (await storedLines(db, campLines(workspaceId, removedId))).filter((line) =>
    parkedIds.has(line.id),
  );
  const moved = linesThatFit(own, parked).map((line) => line.id);
  await db.query(
    `UPDATE camp_memory_lines l SET project_id = $1, removed_at = NULL,
       position = moved.position + (
         SELECT COALESCE(MAX(position), -1) FROM camp_memory_lines WHERE project_id = $1)
     FROM unnest($2::uuid[]) WITH ORDINALITY AS moved (id, position) WHERE l.id = moved.id`,
    [campId, moved],
  );
  await db.query(
    `UPDATE memory_operations SET project_id = $2
     WHERE workspace_id = $1 AND target_kind = 'camp' AND line_id = ANY($3::uuid[])`,
    [workspaceId, campId, moved],
  );
  await moveSuggested(db, workspaceId, removedId, campId, new Date());
  await retireSavedSuggested(db, workspaceId);
}

export async function returnCampLines(
  db: Queryable,
  workspaceId: string,
  removedId: string,
  campId: string,
): Promise<void> {
  if (removedId !== campId) return moveLines(db, workspaceId, removedId, campId);
  await db.query(
    'UPDATE camp_memory_lines SET removed_at = NULL WHERE workspace_id = $1 AND project_id = $2',
    [workspaceId, campId],
  );
  await returnSuggested(db, campId);
}

export async function sweepRemovedCampLines(db: Queryable): Promise<void> {
  await db.query(`DELETE FROM camp_memory_lines WHERE removed_at < now() - interval '1 day'`);
}
