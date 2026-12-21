import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claimNextJob, type Lease } from '../src/persistence/jobs.ts';
import { LeaseLostError } from '../src/persistence/run-events.ts';
import { getRun } from '../src/persistence/runs.ts';
import { holdForUsageLimit, usageWaitOf } from '../src/persistence/usage-waits.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { recoverExpiredLeases } from '../src/workflow/recovery.ts';
import { storeAppender } from '../src/workflow/run-appender.ts';
import { runEvents } from '../src/workflow/run-events.ts';
import { stopRun } from '../src/workflow/stop-run.ts';
import { createTestDb, eventTypes, startChat, type TestDb } from './support.ts';

const WAIT_LINE = 'Claude reached its usage limit. Spark waits for it to reset, then continues.';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

async function runningTurn(): Promise<{ runId: string; lease: Lease }> {
  const { conversationId, runId } = await startChat(t, 'Build the importer.');
  const lease = (await claimNextJob(t.db, 30))!;
  await storeAppender(pgRunStore(t.db), lease)(
    runEvents.started({ runId, threadId: conversationId }),
    {
      transition: { status: 'running' },
    },
  );
  return { runId, lease };
}

function hold(until: Date, options: { worked?: boolean; progressed?: boolean } = {}) {
  return {
    until,
    worked: options.worked ?? false,
    progressed: options.progressed ?? false,
    notes: [runEvents.stepStarted(WAIT_LINE), runEvents.stepFinished(WAIT_LINE)],
  };
}

function inMinutes(minutes: number): Date {
  return new Date(Date.now() + minutes * 60_000);
}

async function jobOf(runId: string) {
  const { rows } = await t.db.query<{
    status: string;
    lease_token: string | null;
    available_at: Date;
  }>('SELECT status, lease_token, available_at FROM jobs WHERE run_id = $1', [runId]);
  return rows[0]!;
}

async function makeAvailable(runId: string): Promise<void> {
  await t.db.query(`UPDATE jobs SET available_at = now() - interval '1 second' WHERE run_id = $1`, [
    runId,
  ]);
}

describe('holding a run until the usage limit resets', () => {
  it('puts the job back in the queue for the reset time and shows when it resumes', async () => {
    const { runId, lease } = await runningTurn();
    const until = inMinutes(30);

    await holdForUsageLimit(t.db, lease, hold(until, { worked: true }));

    const run = await getRun(t.db, runId);
    expect(run?.status).toBe('queued');
    expect(run?.usageWaitUntil).toBe(until.toISOString());
    const job = await jobOf(runId);
    expect(job.status).toBe('queued');
    expect(job.lease_token).toBeNull();
    expect(job.available_at.toISOString()).toBe(until.toISOString());
    expect(await usageWaitOf(t.db, runId)).toEqual({ waits: 1, resume: true });
    expect(await eventTypes(t.db, runId)).toEqual(['RUN_STARTED', 'STEP_STARTED', 'STEP_FINISHED']);
  });

  it('is not claimed before the reset', async () => {
    const { lease } = await runningTurn();
    await holdForUsageLimit(t.db, lease, hold(inMinutes(30)));

    expect(await claimNextJob(t.db, 30)).toBeNull();
  });

  it('is claimed once after the reset, even by two workers at once', async () => {
    const { runId, lease } = await runningTurn();
    await holdForUsageLimit(t.db, lease, hold(inMinutes(30)));
    await makeAvailable(runId);

    const claims = await Promise.all([claimNextJob(t.db, 30), claimNextJob(t.db, 30)]);

    const won = claims.filter((claim) => claim !== null);
    expect(won).toHaveLength(1);
    expect(won[0]?.runId).toBe(runId);
    expect(won[0]?.token).not.toBe(lease.token);
  });

  it('leaves the old lease unable to write once the run is held', async () => {
    const { runId, lease } = await runningTurn();
    await holdForUsageLimit(t.db, lease, hold(inMinutes(30)));

    const append = storeAppender(pgRunStore(t.db), lease);
    await expect(append(runEvents.stepStarted('late'))).rejects.toBeInstanceOf(LeaseLostError);
    expect((await getRun(t.db, runId))?.status).toBe('queued');
  });

  it('survives a restart: recovery does not mark a held run outcome unknown', async () => {
    const { runId, lease } = await runningTurn();
    await holdForUsageLimit(t.db, lease, hold(inMinutes(30)));
    await t.db.query(`UPDATE jobs SET lease_expires_at = now() - interval '1 minute'`);

    expect(await recoverExpiredLeases(t.db)).toBe(0);
    expect((await getRun(t.db, runId))?.status).toBe('queued');
    expect((await jobOf(runId)).status).toBe('queued');
  });

  it('refuses a hold from a lease that was already lost and changes nothing', async () => {
    const { runId, lease } = await runningTurn();
    await t.db.query(`UPDATE jobs SET lease_expires_at = now() - interval '1 second'`);

    await expect(holdForUsageLimit(t.db, lease, hold(inMinutes(30)))).rejects.toBeInstanceOf(
      LeaseLostError,
    );
    expect((await getRun(t.db, runId))?.status).toBe('running');
    expect(await usageWaitOf(t.db, runId)).toEqual({ waits: 0, resume: false });
  });

  it('counts waits in a row and starts again at one after progress', async () => {
    const { runId, lease } = await runningTurn();
    await holdForUsageLimit(t.db, lease, hold(inMinutes(1)));
    await makeAvailable(runId);
    const second = (await claimNextJob(t.db, 30))!;
    await holdForUsageLimit(t.db, second, hold(inMinutes(1)));
    expect((await usageWaitOf(t.db, runId)).waits).toBe(2);

    await makeAvailable(runId);
    const third = (await claimNextJob(t.db, 30))!;
    await holdForUsageLimit(t.db, third, hold(inMinutes(1), { progressed: true }));
    expect((await usageWaitOf(t.db, runId)).waits).toBe(1);
  });

  it('is cancelled at once by Stop, without a second start event', async () => {
    const { runId, lease } = await runningTurn();
    await holdForUsageLimit(t.db, lease, hold(inMinutes(30)));

    const stopped = await stopRun(t.db, runId);

    expect(stopped?.outcome).toBe('stopped');
    expect(stopped?.run.status).toBe('cancelled');
    expect(stopped?.run.usageWaitUntil).toBeUndefined();
    expect((await jobOf(runId)).status).toBe('done');
    const types = await eventTypes(t.db, runId);
    expect(types.filter((type) => type === 'RUN_STARTED')).toHaveLength(1);
    expect(types.at(-1)).toBe('RUN_FINISHED');
  });
});
