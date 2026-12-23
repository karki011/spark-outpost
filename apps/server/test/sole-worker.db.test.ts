import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { claimNextJob, findExpiredLeases } from '../src/persistence/jobs.ts';
import {
  claimSoleWorker,
  expireDeadLeases,
  type SoleWorker,
} from '../src/persistence/sole-worker.ts';
import { recoverExpiredLeases } from '../src/workflow/recovery.ts';
import { createTestDb, startChat, testDatabaseUrl, type TestDb } from './support.ts';

let t: TestDb;
const opened: SoleWorker[] = [];

beforeEach(async () => {
  t = await createTestDb();
});
afterEach(async () => {
  await Promise.all(opened.splice(0).map((worker) => worker.close()));
  await t.cleanup();
});

async function startAnother(): Promise<SoleWorker> {
  const { rows } = await t.db.query<{ schema: string }>('SELECT current_schema() AS schema');
  const worker = await claimSoleWorker(testDatabaseUrl(), rows[0]!.schema);
  opened.push(worker);
  return worker;
}

it('knows whether another worker is alive', async () => {
  const first = await startAnother();
  expect(first.alone).toBe(true);
  expect((await startAnother()).alone).toBe(false);
  await first.close();
  expect((await startAnother()).alone).toBe(true);
});

it('closes a turn a dead worker left at once, not when its lease runs out', async () => {
  const { runId } = await startChat(t, randomUUID());
  expect(await claimNextJob(t.db, 3_600)).not.toBeNull();
  expect(await findExpiredLeases(t.db)).toEqual([]);

  expect(await expireDeadLeases(t.db)).toBe(1);
  expect(await recoverExpiredLeases(t.db)).toBe(1);

  const { rows } = await t.db.query('SELECT status FROM runs WHERE id = $1', [runId]);
  expect(rows).toEqual([{ status: 'outcome_unknown' }]);
});
