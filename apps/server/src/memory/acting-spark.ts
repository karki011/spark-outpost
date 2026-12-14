import type { Queryable } from '../persistence/db.ts';

export async function recordActingSpark(
  db: Queryable,
  runId: string,
  sparkId: string,
): Promise<void> {
  await db
    .query(
      `UPDATE runs SET acting_teammate_id = $2
       WHERE id = $1 AND acting_teammate_id IS DISTINCT FROM $2`,
      [runId, sparkId],
    )
    .catch((error: unknown) => {
      console.error('Could not record which Spark did this turn', error);
    });
}
