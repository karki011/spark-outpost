import pg from 'pg';
import { searchPathOptions, type Queryable } from './db.ts';

const RETRY_MS = 5_000;
const TAKE_LOCK = `SELECT pg_try_advisory_lock(hashtext('spark-worker'), hashtext(current_schema())) AS held`;

export interface SoleWorker {
  alone: boolean;
  close(): Promise<void>;
}

export async function expireDeadLeases(db: Queryable): Promise<number> {
  const { rowCount } = await db.query(
    `UPDATE jobs SET lease_expires_at = now(), updated_at = now()
     WHERE status = 'leased' AND lease_expires_at > now()`,
  );
  return rowCount ?? 0;
}

export async function claimSoleWorker(
  connectionString: string,
  searchPath?: string,
): Promise<SoleWorker> {
  let client: pg.Client | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const drop = async (lost: pg.Client) => {
    if (client === lost) client = null;
    await lost.end().catch(() => undefined);
  };
  const again = () => {
    if (closed || retry) return;
    retry = setTimeout(() => {
      retry = null;
      void take();
    }, RETRY_MS);
    retry.unref();
  };
  const take = async (): Promise<boolean> => {
    const next = new pg.Client({ connectionString, ...searchPathOptions(searchPath) });
    next.on('error', () => void drop(next).then(again));
    try {
      await next.connect();
      const { rows } = await next.query<{ held: boolean }>(TAKE_LOCK);
      if (rows[0]?.held && !closed) {
        client = next;
        return true;
      }
    } catch (error) {
      console.error('Could not check for another worker', error);
    }
    await drop(next);
    again();
    return false;
  };

  const alone = await take();
  return {
    alone,
    async close() {
      closed = true;
      if (retry) clearTimeout(retry);
      if (client) await drop(client);
    },
  };
}
