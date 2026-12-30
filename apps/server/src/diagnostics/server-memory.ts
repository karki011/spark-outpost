import type { ServerMemory } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { workerProcessIds } from '../persistence/sole-worker.ts';
import { listProcesses, serverMemory } from './process-memory.ts';

async function databaseBackend(db: Queryable): Promise<number | null> {
  const { rows } = await db.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
  return rows[0]?.pid ?? null;
}

export async function readServerMemory(db: Queryable): Promise<ServerMemory | null> {
  const [rows, workers, backend] = await Promise.all([
    listProcesses(),
    workerProcessIds(db),
    databaseBackend(db),
  ]);
  if (!rows) return null;
  return serverMemory(rows, { api: process.pid, workers, databaseBackend: backend });
}
