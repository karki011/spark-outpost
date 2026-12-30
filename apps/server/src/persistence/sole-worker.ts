import pg from 'pg';
import { searchPathOptions, type Queryable } from './db.ts';

const RETRY_MS = 1_000;
const KEY = `hashtext('spark-worker'), hashtext(current_schema())`;
const PRESENCE_NAME = 'spark-worker';

export interface WorkerPresence {
  close(): Promise<void>;
}

export interface WorkerPresenceOptions {
  whenAlone: () => Promise<unknown>;
  searchPath?: string;
}

export async function expireDeadLeases(db: Queryable): Promise<number> {
  const { rowCount } = await db.query(
    `UPDATE jobs SET lease_expires_at = now(), updated_at = now()
     WHERE status = 'leased' AND lease_expires_at > now()`,
  );
  return rowCount ?? 0;
}

async function actIfAlone(client: pg.Client, whenAlone: () => Promise<unknown>): Promise<boolean> {
  const { rows } = await client.query<{ alone: boolean }>(
    `SELECT pg_try_advisory_lock(${KEY}) AS alone`,
  );
  if (!rows[0]?.alone) return false;
  await whenAlone().catch((error: unknown) =>
    console.error('Could not close the turns of a stopped worker', error),
  );
  return true;
}

export async function workerProcessIds(db: Queryable): Promise<number[]> {
  const { rows } = await db.query<{ name: string }>(
    `SELECT a.application_name AS name
     FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
     WHERE l.locktype = 'advisory' AND l.granted AND l.objsubid = 2
       AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
       AND l.classid = hashtext('spark-worker')::oid
       AND l.objid = hashtext(current_schema())::oid`,
  );
  const pids = rows.flatMap((row) => {
    const [name, pid] = row.name.split(' ');
    return name === PRESENCE_NAME && /^\d+$/.test(pid ?? '') ? [Number(pid)] : [];
  });
  return [...new Set(pids)];
}

export async function registerWorker(
  connectionString: string,
  { whenAlone, searchPath }: WorkerPresenceOptions,
): Promise<WorkerPresence> {
  let client: pg.Client | null = null;
  let closed = false;
  let starting = true;

  const attempt = async (): Promise<boolean> => {
    const next = new pg.Client({
      connectionString,
      keepAlive: true,
      application_name: `${PRESENCE_NAME} ${process.pid}`,
      ...searchPathOptions(searchPath),
    });
    next.on('error', () => undefined);
    next.on('end', () => {
      if (client !== next) return;
      client = null;
      if (!closed) void register();
    });
    try {
      await next.connect();
      const alone = starting && (await actIfAlone(next, whenAlone));
      await next.query(`SELECT pg_advisory_lock_shared(${KEY})`);
      if (alone) await next.query(`SELECT pg_advisory_unlock(${KEY})`);
      client = next;
      starting = false;
      return true;
    } catch (error) {
      console.error('Could not register this worker', error);
      await next.end().catch(() => undefined);
      return false;
    }
  };
  const register = async (): Promise<void> => {
    while (!closed && !(await attempt())) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
    if (closed) await client?.end().catch(() => undefined);
  };

  await register();
  return {
    async close() {
      closed = true;
      await client?.end().catch(() => undefined);
    },
  };
}
