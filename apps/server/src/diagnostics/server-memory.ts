import type { ServerMemory } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { workerProcessIds } from '../persistence/sole-worker.ts';
import { listProcesses, serverMemory } from './process-memory.ts';

async function localDatabaseBackend(db: Queryable): Promise<number | null> {
  const { rows } = await db.query<{ pid: number; local: boolean }>(
    `SELECT pg_backend_pid() AS pid,
       inet_server_addr() IS NULL OR host(inet_server_addr()) IN ('127.0.0.1', '::1') AS local`,
  );
  return rows[0]?.local ? rows[0].pid : null;
}

export async function readServerMemory(db: Queryable): Promise<ServerMemory | null> {
  const [rows, workers, backend] = await Promise.all([
    listProcesses(),
    workerProcessIds(db),
    localDatabaseBackend(db),
  ]);
  if (!rows) return null;
  return serverMemory(rows, { api: process.pid, workers, databaseBackend: backend });
}
