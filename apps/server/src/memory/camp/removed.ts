import type { Queryable } from '../../persistence/db.ts';

export async function parkCampLines(db: Queryable, campId: string): Promise<void> {
  await db.query('UPDATE camp_memory_lines SET removed_at = now() WHERE project_id = $1', [campId]);
}

export async function returnCampLines(
  db: Queryable,
  workspaceId: string,
  removedId: string,
  campId: string,
): Promise<void> {
  await db.query(
    `UPDATE camp_memory_lines SET project_id = $3, removed_at = NULL
     WHERE workspace_id = $1 AND project_id = $2 AND removed_at IS NOT NULL
       AND ($2 = $3 OR NOT EXISTS (SELECT 1 FROM camp_memory_lines WHERE project_id = $3))`,
    [workspaceId, removedId, campId],
  );
  await db.query(
    'UPDATE memory_operations SET project_id = $3 WHERE workspace_id = $1 AND project_id = $2',
    [workspaceId, removedId, campId],
  );
}

export async function sweepRemovedCampLines(db: Queryable): Promise<void> {
  await db.query(`DELETE FROM camp_memory_lines WHERE removed_at < now() - interval '1 day'`);
}
