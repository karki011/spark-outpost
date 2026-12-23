import pg from 'pg';
import { searchPathOptions, type Queryable } from './db.ts';

const RETRY_MS = 1_000;
const KEY = `hashtext('spark-worker'), hashtext(current_schema())`;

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
