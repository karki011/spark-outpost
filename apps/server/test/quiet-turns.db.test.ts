import { TURN_WATCH_ACTIVITY, type TurnWatch } from '@spark-outpost/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claimNextJob, type Lease } from '../src/persistence/jobs.ts';
import { listQuietTurns } from '../src/persistence/quiet-turns.ts';
import { appendRunEvent } from '../src/persistence/run-events.ts';
import { runEvents } from '../src/workflow/run-events.ts';
import { createTestApp, localClient } from './app-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

interface Turn {
  conversationId: string;
  runId: string;
  lease: Lease;
}

async function runningTurn(content: string): Promise<Turn> {
  const chat = await startChat(t, content);
  const lease = (await claimNextJob(t.db, 30))!;
  const identity = { runId: chat.runId, threadId: chat.conversationId };
  await appendRunEvent(t.db, lease, runEvents.started(identity), {
    transition: { status: 'running' },
  });
  return { ...chat, lease };
}

const parkedQuiet: TurnWatch = {
  state: 'parked',
  since: '2026-12-18T10:00:10.000Z',
  lastEventAt: '2026-12-18T10:00:00.000Z',
  quiet: true,
  agents: 0,
  tasks: 1,
};

const watch = (turn: Turn, record: object) =>
  appendRunEvent(
    t.db,
    turn.lease,
    runEvents.activity(TURN_WATCH_ACTIVITY, TURN_WATCH_ACTIVITY, { ...record }),
  );

const quietRuns = async () => (await listQuietTurns(t.db, t.workspaceId)).map((turn) => turn.runId);

describe('the quiet turns Health lists', () => {
  it('lists a running turn whose newest watchdog record is quiet, with its state and last event', async () => {
    const turn = await runningTurn('Watch CI');
    await watch(turn, parkedQuiet);

    const [listed] = await listQuietTurns(t.db, t.workspaceId);

    expect(listed).toMatchObject({
      ...parkedQuiet,
      runId: turn.runId,
      conversationId: turn.conversationId,
    });
    expect(listed?.title).toEqual(expect.any(String));
  });

  it('goes by the newest record, so a turn the agent came back to is not listed', async () => {
    const turn = await runningTurn('Watch CI');
    await watch(turn, parkedQuiet);
    await watch(turn, { ...parkedQuiet, quiet: false });
    expect(await quietRuns()).toEqual([]);

    await watch(turn, { ...parkedQuiet, state: 'prompt' });
    expect(await quietRuns()).toEqual([turn.runId]);
  });

  it('leaves out turns with no record, turns that ended, and archived chats', async () => {
    await runningTurn('Never quiet');
    const ended = await runningTurn('Ended');
    await watch(ended, parkedQuiet);
    const identity = { runId: ended.runId, threadId: ended.conversationId };
    await appendRunEvent(t.db, ended.lease, runEvents.finished(identity), {
      transition: { status: 'succeeded' },
    });
    const archived = await runningTurn('Archived');
    await watch(archived, parkedQuiet);
    await t.db.query('UPDATE conversations SET archived_at = now() WHERE id = $1', [
      archived.conversationId,
    ]);

    expect(await quietRuns()).toEqual([]);
  });

  it('skips a record that is not a watchdog record Spark wrote', async () => {
    const turn = await runningTurn('Odd record');
    await watch(turn, { quiet: true, state: 'elsewhere' });

    expect(await quietRuns()).toEqual([]);
  });

  it('is served to the Mac app', async () => {
    const turn = await runningTurn('Watch CI');
    await watch(turn, parkedQuiet);

    const response = await localClient(createTestApp(t)).get('/api/quiet-turns');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject([{ runId: turn.runId, state: 'parked', tasks: 1 }]);
  });
});
