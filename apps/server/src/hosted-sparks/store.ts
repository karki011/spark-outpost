import type { HostedSparkStatus } from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';

export interface HostedSparkRow {
  id: string;
  name: string;
  origin: string;
  email: string | null;
  role: 'admin' | 'member' | null;
  status: HostedSparkStatus;
  statusMessage: string | null;
  checkedAt: Date | null;
  relinkPending: boolean;
}

export class HostedSparkTakenError extends Error {}

const COLUMNS = `id, name, origin, email, role, status, status_message AS "statusMessage",
  checked_at AS "checkedAt", relink_pending AS "relinkPending"`;

export async function listHostedSparks(db: Db, workspaceId: string): Promise<HostedSparkRow[]> {
  const { rows } = await db.query<HostedSparkRow>(
    `SELECT ${COLUMNS} FROM hosted_spark_connections WHERE workspace_id = $1
     ORDER BY created_at, id`,
    [workspaceId],
  );
  return rows;
}

export async function hostedSpark(
  db: Db,
  workspaceId: string,
  id: string,
): Promise<HostedSparkRow | null> {
  const { rows } = await db.query<HostedSparkRow>(
    `SELECT ${COLUMNS} FROM hosted_spark_connections WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id],
  );
  return rows[0] ?? null;
}

export async function addHostedSpark(
  db: Db,
  workspaceId: string,
  spark: { origin: string; name: string },
): Promise<HostedSparkRow> {
  const { rows } = await db.query<HostedSparkRow>(
    `INSERT INTO hosted_spark_connections (id, workspace_id, origin, name)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (workspace_id, origin) DO NOTHING
     RETURNING ${COLUMNS}`,
    [newId(), workspaceId, spark.origin, spark.name],
  );
  if (!rows[0]) throw new HostedSparkTakenError('That hosted Spark is already connected.');
  return rows[0];
}

export interface HostedSparkCheck {
  status: HostedSparkStatus;
  statusMessage: string | null;
  identity?: { name: string; email: string | null; role: 'admin' | 'member' | null };
  relink?: boolean;
}

export async function recordHostedSparkCheck(
  db: Db,
  workspaceId: string,
  id: string,
  check: HostedSparkCheck,
): Promise<void> {
  const identity = check.identity ?? null;
  await db.query(
    `UPDATE hosted_spark_connections
     SET status = $3, status_message = $4, checked_at = now(),
       name = COALESCE($5, name),
       email = CASE WHEN $6::boolean THEN $7 ELSE email END,
       role = CASE WHEN $6::boolean THEN $8 ELSE role END,
       relink_pending = relink_pending OR $9
     WHERE workspace_id = $1 AND id = $2`,
    [
      workspaceId,
      id,
      check.status,
      check.statusMessage?.slice(0, 300) ?? null,
      identity?.name.slice(0, 60) || null,
      identity !== null,
      identity?.email ?? null,
      identity?.role ?? null,
      check.relink === true,
    ],
  );
}

export async function removeHostedSpark(db: Db, workspaceId: string, id: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `DELETE FROM hosted_spark_connections WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id],
  );
  return (rowCount ?? 0) > 0;
}

export async function clearHostedSparkRelink(
  db: Db,
  workspaceId: string,
  id: string,
): Promise<void> {
  await db.query(
    `UPDATE hosted_spark_connections SET relink_pending = false
     WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id],
  );
}
