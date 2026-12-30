import type { ServerMemory } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { workerProcessIds } from '../persistence/sole-worker.ts';
import { listProcesses, serverMemory } from './process-memory.ts';

async function databaseProcessIds(db: Queryable): Promise<number[]> {
  const { rows } = await db.query<{ pid: number }>(
    `SELECT pg_backend_pid() AS pid
     UNION
     SELECT pid FROM pg_stat_activity
     WHERE backend_type IN ('checkpointer', 'background writer', 'walwriter')`,
  );
  return rows.map((row) => row.pid);
}

export async function readServerMemory(db: Queryable): Promise<ServerMemory | null> {
  const [workers, database] = await Promise.all([workerProcessIds(db), databaseProcessIds(db)]);
  const rows = await listProcesses();
  if (!rows) return null;
  return serverMemory(rows, { api: process.pid, workers, database });
}
