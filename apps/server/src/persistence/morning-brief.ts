import type { Queryable } from './db.ts';

export async function claimMorningBrief(
  db: Queryable,
  workspaceId: string,
  day: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE profiles SET morning_brief_tried_on = $2::date
     WHERE workspace_id = $1
       AND (morning_brief_tried_on IS NULL OR morning_brief_tried_on < $2::date)`,
    [workspaceId, day],
  );
  return rowCount === 1;
}
