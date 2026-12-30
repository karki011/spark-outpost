import { serverMemorySchema } from '@spark-outpost/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  registerWorker,
  workerProcessIds,
  type WorkerPresence,
} from '../src/persistence/sole-worker.ts';
import { createTestApp, localClient } from './app-support.ts';
import { createTestDb, testDatabaseUrl, type TestDb } from './support.ts';

let t: TestDb;
let presence: WorkerPresence | null = null;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await presence?.close();
  presence = null;
  await t.cleanup();
});

async function startWorker(): Promise<void> {
  const { rows } = await t.db.query<{ schema: string }>('SELECT current_schema() AS schema');
  presence = await registerWorker(testDatabaseUrl(), {
    searchPath: rows[0]!.schema,
    whenAlone: async () => undefined,
  });
}

describe('workerProcessIds', () => {
  it('names no process while no worker is registered', async () => {
    expect(await workerProcessIds(t.db)).toEqual([]);
  });

  it('names the process of a registered worker and forgets it once it stops', async () => {
    await startWorker();
    expect(await workerProcessIds(t.db)).toEqual([process.pid]);
    await presence?.close();
    presence = null;
    expect(await workerProcessIds(t.db)).toEqual([]);
  });

  it('leaves out a worker of another schema in the same database', async () => {
    const other = await createTestDb();
    try {
      await startWorker();
      expect(await workerProcessIds(other.db)).toEqual([]);
    } finally {
      await other.cleanup();
    }
  });
});

describe.skipIf(process.platform === 'win32')('GET /api/memory', () => {
  it('reports the memory of this process and of the database', async () => {
    const response = await localClient(createTestApp(t)).get('/api/memory');
    expect(response.status).toBe(200);
    const memory = serverMemorySchema.parse(response.body);
    expect(memory.server).toBeGreaterThan(0);
    expect(memory.database).toBeGreaterThan(0);
    expect(memory.agents).toEqual({ count: 0, bytes: 0 });
  });
});
