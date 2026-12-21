import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Run } from '@spark-outpost/contracts';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { recordAccount } from '../src/model-access/store.ts';
import { insertChatAsk } from '../src/persistence/chat-asks.ts';
import { createConversation, sendUserMessage } from '../src/persistence/conversations.ts';
import { getRun } from '../src/persistence/runs.ts';
import { usageWaitOf } from '../src/persistence/usage-waits.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { childEnvironment } from '../src/setup/environment.ts';
import { startWorker, type Worker } from '../src/workflow/worker.ts';
import { FAKE_ACP_LAUNCH as launch } from './fake-acp-support.ts';
import { FAKE_AGENT_MODES } from './fake-agent-modes.ts';
import { connectCliProvider, createTestDb, eventually, type TestDb } from './support.ts';

const HOUR = 60 * 60 * 1000;
const MAX = { kind: 'account' as const, label: 'Claude Max', plan: 'max' };
const AUTH_STATUS = {
  authStatus: { kind: 'account', label: 'Claude Max', account: { plan: 'max' } },
};
const LIMITED = '#ratelimit #usagelimit';

let t: TestDb;
let worker: Worker | null = null;
let folder: string;

beforeEach(async () => {
  t = await createTestDb();
  folder = mkdtempSync(join(tmpdir(), 'spark-usage-wait-'));
  await connectCliProvider(t, 'claude');
  await recordAccount(t.db, t.workspaceId, 'claude', MAX);
});

afterEach(async () => {
  await worker?.stop();
  worker = null;
  rmSync(folder, { recursive: true, force: true });
  await t.cleanup();
});

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

function limitFixture(reset: Date): string {
  const file = join(folder, `${randomUUID()}.json`);
  const meta = {
    status: 'rejected',
    rateLimitType: 'five_hour',
    resetsAt: seconds(reset),
    unifiedWindows: { five_hour: { utilization: 1, resetsAt: seconds(reset) } },
  };
  const update = { sessionUpdate: 'session_info_update', _meta: { '_claude/rateLimit': meta } };
  writeFileSync(file, JSON.stringify({ sessionId: 'redacted', update }));
  return file;
}

function startClaude(fixture: string) {
  const provider = createAcpProvider({
    definition: { ...agentDefinitions.claude, ...FAKE_AGENT_MODES },
    launch,
    cancelGraceMs: 2_000,
    env: {
      ...childEnvironment(process.env),
      FAKE_ACP_RATE_LIMIT: fixture,
      FAKE_ACP_AUTH_STATUS: JSON.stringify(AUTH_STATUS),
    },
  });
  worker = startWorker({
    db: t.db,
    runStore: pgRunStore(t.db),
    providers: new Map([['claude', provider]]),
    leaseSeconds: 30,
    pollMs: 20,
    cancelPollMs: 20,
  });
}

async function message(content: string, asTask: boolean): Promise<string> {
  const conversationId = randomUUID();
  await createConversation(t.db, t.workspaceId, conversationId);
  const messageId = randomUUID();
  if (asTask) {
    await insertChatAsk(t.db, {
      id: messageId,
      workspaceId: t.workspaceId,
      kind: 'task',
      fromConversationId: null,
      fromRunId: null,
      fromTitle: 'Camp conversation',
      toConversationId: conversationId,
      body: content,
      replyTo: null,
      wantsReply: true,
    });
  }
  const sent = await sendUserMessage(
    t.db,
    conversationId,
    { id: messageId, content },
    { provider: 'claude', model: null, effort: null },
    t.workspaceId,
  );
  return sent.run.id;
}

function settled(runId: string, done: (run: Run) => boolean): Promise<Run> {
  return eventually(async () => {
    const run = await getRun(t.db, runId);
    return run && done(run) ? run : null;
  }, 30_000);
}

describe('a thread task that reaches the usage limit', { timeout: 60_000 }, () => {
  it('waits in the queue until the plan window resets instead of failing', async () => {
    const reset = new Date(Date.now() + 2 * HOUR);
    const runId = await message(LIMITED, true);
    startClaude(limitFixture(reset));

    const run = await settled(runId, (current) => current.usageWaitUntil !== undefined);

    expect(run.status).toBe('queued');
    expect(run.error).toBeNull();
    expect(Date.parse(run.usageWaitUntil!)).toBe(seconds(reset) * 1000);
    expect((await usageWaitOf(t.db, runId)).waits).toBe(1);
  });

  it('fails with the usage limit message after three waits in a row', async () => {
    const runId = await message(LIMITED, true);
    await t.db.query('UPDATE runs SET usage_waits = 3 WHERE id = $1', [runId]);
    startClaude(limitFixture(new Date(Date.now() + 2 * HOUR)));

    const run = await settled(runId, (current) => current.finishedAt !== null);

    expect(run.status).toBe('failed');
    expect(run.error).toMatch(/^Claude has reached this account's 5-hour limit\. It resets /);
  });

  it('never holds the user’s own chat turn', async () => {
    const runId = await message(LIMITED, false);
    startClaude(limitFixture(new Date(Date.now() + 2 * HOUR)));

    const run = await settled(runId, (current) => current.finishedAt !== null);

    expect(run.status).toBe('failed');
    expect(run.usageWaitUntil).toBeUndefined();
  });
});
