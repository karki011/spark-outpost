import { expect } from 'vitest';
import type { DbClient } from '../src/persistence/db.ts';
import { lockTopRun, requestCancel } from '../src/persistence/runs.ts';
import type { TestDb } from './support.ts';

export async function untilBlockedBy(t: TestDb, holder: DbClient): Promise<void> {
  const { rows } = await holder.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
  await expect
    .poll(async () => {
      const blocked = await t.db.query(
        'SELECT 1 FROM pg_stat_activity WHERE $1 = ANY (pg_blocking_pids(pid))',
        [rows[0]!.pid],
      );
      return blocked.rowCount;
    })
    .toBe(1);
}

export async function duringUnsavedStop(
  t: TestDb,
  runId: string,
  work: (saveOnceBlocked: () => Promise<void>) => Promise<void>,
): Promise<void> {
  const stop = await t.db.connect();
  try {
    await stop.query('BEGIN');
    await lockTopRun(stop, runId);
    await requestCancel(stop, runId);
    await work(async () => {
      await untilBlockedBy(t, stop);
      await stop.query('COMMIT');
    });
  } finally {
    await stop.query('ROLLBACK');
    stop.release();
  }
}
