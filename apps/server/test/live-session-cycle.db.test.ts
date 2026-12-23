import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createConversation, sendUserMessage } from '../src/persistence/conversations.ts';
import type { Provider } from '../src/providers/provider.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { startWorker, type Worker } from '../src/workflow/worker.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';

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

function continuingAgent(conversationId: string): Provider {
  let announce: (conversationId: string) => void = () => undefined;
  let continuing = false;
  let turns = 0;
  return {
    name: 'fake',
    async *run() {
      turns += 1;
      continuing = turns === 1;
      yield { kind: 'text_delta', delta: turns === 1 ? 'Answered.' : 'Went on by myself.' };
      if (!continuing) return;
      announce(conversationId);
      await delay(300);
    },
    sessions: {
      onCycle(listener) {
        announce = listener;
        return () => undefined;
      },
      waiting: () => (continuing ? [conversationId] : []),
      conversations: () => [],
      workdirs: () => [],
      close: async () => undefined,
      closeAll: async () => undefined,
    },
  };
}

it('starts the agent’s own turn when the run it was refused beside has ended', async () => {
  const { id } = await createConversation(t.db, t.workspaceId, randomUUID());
  worker = startWorker({
    db: t.db,
    runStore: pgRunStore(t.db),
    providers: new Map([['fake', continuingAgent(id)]]),
    queueTarget: async () => ({ provider: 'fake' }),
    leaseSeconds: 30,
    pollMs: 20,
    recoveryEveryMs: 60_000,
  });
  await sendUserMessage(t.db, id, { id: randomUUID(), content: 'Hello' }, { provider: 'fake' });

  const [first, own] = await eventually(async () => {
    const { rows } = await t.db.query<{
      source: string | null;
      status: string;
      created_at: Date;
      finished_at: Date | null;
    }>(
      `SELECT source, status, created_at, finished_at FROM runs
       WHERE conversation_id = $1 ORDER BY created_at, id`,
      [id],
    );
    return rows[1]?.status === 'succeeded' ? rows : null;
  }, 20_000);

  expect(first?.status).toBe('succeeded');
  expect(own?.source).toBe('agent_cycle');
  const waitedMs = own!.created_at.getTime() - first!.finished_at!.getTime();
  expect(waitedMs).toBeGreaterThanOrEqual(0);
  expect(waitedMs).toBeLessThan(5_000);
});
