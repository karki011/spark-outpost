import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { claimNextJob, findExpiredLeases } from '../src/persistence/jobs.ts';
import {
  expireDeadLeases,
  registerWorker,
  type WorkerPresence,
} from '../src/persistence/sole-worker.ts';
import { recoverExpiredLeases } from '../src/workflow/recovery.ts';
import { createTestDb, startChat, testDatabaseUrl, type TestDb } from './support.ts';

let t: TestDb;
const opened: WorkerPresence[] = [];

beforeEach(async () => {
  t = await createTestDb();
});
afterEach(async () => {
  await Promise.all(opened.splice(0).map((worker) => worker.close()));
  await t.cleanup();
});

async function startWorker() {
  const { rows } = await t.db.query<{ schema: string }>('SELECT current_schema() AS schema');
  let alone = false;
  const presence = await registerWorker(testDatabaseUrl(), {
    searchPath: rows[0]!.schema,
    whenAlone: async () => {
      alone = true;
      await expireDeadLeases(t.db);
    },
  });
  opened.push(presence);
  return { presence, alone };
}

it('closes the turns of a dead worker at once when no other worker is alive', async () => {
  const { runId } = await startChat(t, randomUUID());
  expect(await claimNextJob(t.db, 3_600)).not.toBeNull();
  expect(await findExpiredLeases(t.db)).toEqual([]);

  expect((await startWorker()).alone).toBe(true);
  expect(await recoverExpiredLeases(t.db)).toBe(1);

  const { rows } = await t.db.query('SELECT status FROM runs WHERE id = $1', [runId]);
  expect(rows).toEqual([{ status: 'outcome_unknown' }]);
});

it('leaves the turns of a second worker alone after the first one has stopped', async () => {
  const first = await startWorker();
  expect((await startWorker()).alone).toBe(false);
  await startChat(t, randomUUID());
  expect(await claimNextJob(t.db, 3_600)).not.toBeNull();
  await first.presence.close();

  expect((await startWorker()).alone).toBe(false);
  expect(await findExpiredLeases(t.db)).toEqual([]);
});
