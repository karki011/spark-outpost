import { setTimeout as delay } from 'node:timers/promises';
import { TURN_WATCH_ACTIVITY, type TurnWatch } from '@spark-outpost/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getRun } from '../src/persistence/runs.ts';
import type { Provider, ProviderOutput } from '../src/providers/provider.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import type { RunStore } from '../src/run-store/run-store.ts';
import { startWorker, type Worker } from '../src/workflow/worker.ts';
import { createTestDb, eventually, startChat, type TestDb } from './support.ts';

const SLOW_STEP = 'Slow to record';
const SLOW_WRITE_MS = 1_500;
const QUIET_MS = 600;
const ARRIVAL_EVERY_MS = 50;

let t: TestDb;
let worker: Worker | null = null;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await worker?.stop();
  worker = null;
  await t.cleanup();
});

function steadyAgent(): Provider {
  return {
    name: 'fake',
    async *run(turn) {
      turn.steering?.cannotSteer?.();
      const arrived: ProviderOutput[] = [];
      const arrive = (output: ProviderOutput) => {
        turn.observe?.(output);
        arrived.push(output);
      };
      arrive({ kind: 'step_started', name: SLOW_STEP });
      const working = setInterval(
        () => arrive({ kind: 'text_delta', delta: 'Still working. ' }),
        ARRIVAL_EVERY_MS,
      );
      const until = Date.now() + SLOW_WRITE_MS + 300;
      try {
        while (Date.now() < until || arrived.length > 0) {
          const next = arrived.shift();
          if (next) yield next;
          else await delay(10);
        }
      } finally {
        clearInterval(working);
      }
      yield { kind: 'step_finished', name: SLOW_STEP };
    },
  };
}

function slowToRecordOnce(store: RunStore): RunStore {
  let slowed = false;
  return {
    ...store,
    appendEvents: async (lease, events, options) => {
      if (!slowed && JSON.stringify(events).includes(SLOW_STEP)) {
        slowed = true;
        await delay(SLOW_WRITE_MS);
      }
      return store.appendEvents(lease, events, options);
    },
  };
}

async function watchRecords(runId: string): Promise<TurnWatch[]> {
  const { rows } = await t.db.query<{ content: TurnWatch }>(
    `SELECT payload->'content' AS content FROM run_events
     WHERE run_id = $1 AND payload->>'activityType' = $2 ORDER BY seq`,
    [runId, TURN_WATCH_ACTIVITY],
  );
  return rows.map((row) => row.content);
}

describe('the quiet-turn watch while Spark is slow to record what the agent sent', () => {
  it('goes by when the agent’s output arrived, so a working agent is never recorded as quiet', async () => {
    const chat = await startChat(t, 'Work');
    worker = startWorker({
      db: t.db,
      runStore: slowToRecordOnce(pgRunStore(t.db)),
      providers: new Map([['fake', steadyAgent()]]),
      leaseSeconds: 30,
      pollMs: 20,
      turnWatch: { quietMs: QUIET_MS, tickMs: 20 },
    });

    const run = await eventually(async () => {
      const now = await getRun(t.db, chat.runId);
      return now?.status === 'succeeded' ? now : null;
    });

    expect(run.status).toBe('succeeded');
    expect(await watchRecords(chat.runId)).toEqual([]);
  });
});
