import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConversation, sendUserMessage } from '../src/persistence/conversations.ts';
import type { DbClient } from '../src/persistence/db.ts';
import { insertOrchestration } from '../src/persistence/orchestrations.ts';
import { truncateTables } from '../src/persistence/truncate.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await t.cleanup();
});

const RESET_TABLES = ['jobs', 'run_events', 'messages', 'runs', 'conversations'];
const WAIT_TIMEOUT_MS = 15_000;
const POLL_MS = 10;

async function waitUntilBlockedOnLock(queryPrefix: string): Promise<void> {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const { rows } = await t.db.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE datname = current_database()
         AND pid <> pg_backend_pid()
         AND wait_event_type = 'Lock'
         AND query LIKE $1`,
      [`${queryPrefix}%`],
    );
    if (rows.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error(
    `No backend running "${queryPrefix}" was waiting on a lock within ${WAIT_TIMEOUT_MS} ms`,
  );
}

async function seedRun(): Promise<string> {
  const conversation = await createConversation(t.db, t.workspaceId, randomUUID());
  const sent = await sendUserMessage(
    t.db,
    conversation.id,
    { id: randomUUID(), content: 'Hello' },
    { provider: 'fake' },
  );
  await insertOrchestration(t.db, {
    runId: sent.run.id,
    depth: 'direct',
    depthSource: 'rules',
    risk: 'read-only',
  });
  return sent.run.id;
}

async function readerHoldingOrchestrations(runId: string): Promise<DbClient> {
  const reader = await t.db.connect();
  await reader.query('BEGIN');
  await reader.query('SELECT run_id FROM orchestrations WHERE run_id = $1', [runId]);
  return reader;
}

async function readRuns(reader: DbClient, runId: string): Promise<unknown> {
  try {
    await reader.query('SELECT id FROM runs WHERE id = $1', [runId]);
    await reader.query('COMMIT');
    return null;
  } catch (error) {
    await reader.query('ROLLBACK');
    return error;
  } finally {
    reader.release();
  }
}

describe('resetting tables under a live orchestration', () => {
  it('reproduces the deadlock with a plain TRUNCATE that locks runs before orchestrations', async () => {
    const runId = await seedRun();
    const reader = await readerHoldingOrchestrations(runId);
    const truncating = t.db.connect().then(async (client) => {
      try {
        await client.query(`TRUNCATE ${RESET_TABLES.join(', ')} CASCADE`);
        return null;
      } catch (error) {
        return error;
      } finally {
        client.release();
      }
    });
    await waitUntilBlockedOnLock('TRUNCATE');
    const outcomes = await Promise.all([readRuns(reader, runId), truncating]);
    expect(outcomes).toContainEqual(expect.objectContaining({ code: '40P01' }));
  });

  it('truncates without deadlocking a reader that locks orchestrations then runs', async () => {
    const runId = await seedRun();
    const reader = await readerHoldingOrchestrations(runId);
    const truncating = truncateTables(t.db, RESET_TABLES);
    await waitUntilBlockedOnLock('TRUNCATE');
    expect(await readRuns(reader, runId)).toBeNull();
    await truncating;
    const { rows } = await t.db.query('SELECT 1 FROM runs UNION ALL SELECT 1 FROM orchestrations');
    expect(rows).toEqual([]);
  });

  it('retries a statement that loses a deadlock once, and fails when it loses again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await t.db.query('CREATE SEQUENCE statement_tries');
    await t.db.query(`
      CREATE FUNCTION lose_deadlock(times integer) RETURNS bigint LANGUAGE plpgsql AS $$
      DECLARE tried bigint := nextval('statement_tries');
      BEGIN
        IF tried <= times THEN
          RAISE EXCEPTION 'deadlock detected' USING ERRCODE = 'deadlock_detected';
        END IF;
        RETURN tried;
      END $$`);
    const { rows } = await t.db.query<{ tried: string }>('SELECT lose_deadlock(1) AS tried');
    expect(Number(rows[0]!.tried)).toBe(2);
    expect(warn).toHaveBeenCalledExactlyOnceWith('Database deadlock; retrying once.');

    await t.db.query("SELECT setval('statement_tries', 1, false)");
    await expect(t.db.query('SELECT lose_deadlock(2)')).rejects.toMatchObject({ code: '40P01' });
  });
});
