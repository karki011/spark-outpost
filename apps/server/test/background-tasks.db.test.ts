import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { readTaskOutput } from '../src/background-tasks/output-reader.ts';
import {
  requestTaskStop,
  runBackgroundTask,
  taskOutputFile,
} from '../src/persistence/background-tasks.ts';
import {
  createConversation,
  getConversationDetail,
  sendUserMessage,
} from '../src/persistence/conversations.ts';
import { getRun } from '../src/persistence/runs.ts';
import { ParkedTurns } from '../src/workflow/parked-turns.ts';
import { startWorker, type Worker } from '../src/workflow/worker.ts';
import { FAKE_ACP_LAUNCH } from './fake-acp-support.ts';
import { FAKE_AGENT_MODES } from './fake-agent-modes.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';

let t: TestDb;
let worker: Worker | null = null;

beforeEach(async () => {
  t = await createTestDb();
  const provider = createAcpProvider({
    definition: { ...agentDefinitions.claude, name: 'Fake', ...FAKE_AGENT_MODES },
    launch: FAKE_ACP_LAUNCH,
  });
  worker = startWorker({
    db: t.db,
    runStore: pgRunStore(t.db),
    providers: new Map([['claude', provider]]),
    leaseSeconds: 30,
    parked: new ParkedTurns(),
    pollMs: 20,
    cancelPollMs: 20,
  });
});

afterEach(async () => {
  await worker?.stop();
  worker = null;
  await t.cleanup();
});

async function send(content: string) {
  const conversation = await createConversation(t.db, t.workspaceId, randomUUID());
  const sent = await sendUserMessage(
    t.db,
    conversation.id,
    { id: randomUUID(), content },
    { provider: 'claude' },
  );
  return { conversationId: conversation.id, runId: sent.run.id };
}

it('records a background task, keeps its output path on the server and stops it on request', async () => {
  const { conversationId, runId } = await send('Run the tests #build #backgroundshellforever');
  const path = await eventually(() => taskOutputFile(t.db, runId, 'shell-1'), 20_000);
  const running = await eventually(async () => {
    const task = await runBackgroundTask(t.db, runId, 'shell-1');
    return task?.hasOutput ? task : null;
  }, 10_000);
  expect(running).toMatchObject({
    title: 'Run the database tests',
    command: 'pnpm test:db',
    state: 'running',
    canStop: true,
    hasOutput: true,
  });
  expect(JSON.stringify(running)).not.toContain(path);
  const output = await eventually(async () => {
    const read = await readTaskOutput(path, 'shell-1', []);
    return read && read.lines.length > 0 ? read : null;
  }, 10_000);
  expect(output.lines.at(-1)).toMatch(/\[\d+\/40\] keeps test \d+/);
  expect(await readTaskOutput(path, 'other', [])).toBeNull();

  expect(await requestTaskStop(t.db, runId, 'shell-1')).toBe(true);
  const stopped = await eventually(async () => {
    const task = await runBackgroundTask(t.db, runId, 'shell-1');
    return task?.state === 'stopped' ? task : null;
  }, 20_000);
  expect(stopped.canStop).toBe(false);
  const run = await eventually(async () => {
    const found = await getRun(t.db, runId);
    return found?.finishedAt ? found : null;
  }, 20_000);
  expect(run.status).toBe('succeeded');
  expect(await requestTaskStop(t.db, runId, 'shell-1')).toBe(false);
  const detail = await getConversationDetail(t.db, conversationId);
  expect(detail?.backgroundTasks?.[runId]?.[0]).toMatchObject({ id: 'shell-1', state: 'stopped' });
});
