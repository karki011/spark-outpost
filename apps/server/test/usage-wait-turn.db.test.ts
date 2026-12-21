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
import { mentionableSparks } from '../src/persistence/spark-mentions.ts';
import { usageWaitOf } from '../src/persistence/usage-waits.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { childEnvironment } from '../src/setup/environment.ts';
import { startWorker, type Worker } from '../src/workflow/worker.ts';
import { FAKE_ACP_LAUNCH as launch } from './fake-acp-support.ts';
import { FAKE_AGENT_MODES } from './fake-agent-modes.ts';
import { newSpark } from './crew-workflow-support.ts';
import {
  connectCliProvider,
  createTestDb,
  eventTypes,
  eventually,
  type TestDb,
} from './support.ts';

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

function startClaude(fixture: string, extraEnv: Record<string, string> = {}) {
  const provider = createAcpProvider({
    definition: { ...agentDefinitions.claude, ...FAKE_AGENT_MODES },
    launch,
    cancelGraceMs: 2_000,
    env: {
      ...childEnvironment(process.env),
      FAKE_ACP_RATE_LIMIT: fixture,
      FAKE_ACP_AUTH_STATUS: JSON.stringify(AUTH_STATUS),
      ...extraEnv,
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

async function repliesOf(runId: string): Promise<string[]> {
  const { rows } = await t.db.query<{ text: string }>(
    `SELECT COALESCE(final_reply, content) AS text FROM messages
     WHERE run_id = $1 AND role = 'assistant' ORDER BY created_at, id`,
    [runId],
  );
  return rows.map((row) => row.text);
}

async function makeAvailable(runId: string): Promise<void> {
  await t.db.query(`UPDATE jobs SET available_at = now() - interval '1 second' WHERE run_id = $1`, [
    runId,
  ]);
}

describe('a held thread task after the reset', { timeout: 60_000 }, () => {
  it('continues with the resume note and reports only the final reply', async () => {
    const armed = join(folder, 'armed');
    writeFileSync(armed, '');
    const runId = await message('Write the summary #usagelimitonce', true);
    startClaude(limitFixture(new Date(Date.now() + 2 * HOUR)), {
      FAKE_ACP_USAGE_LIMIT_ONCE: armed,
    });

    await settled(runId, (current) => current.usageWaitUntil !== undefined);
    expect(await repliesOf(runId)).toEqual([]);
    await makeAvailable(runId);
    const run = await settled(runId, (current) => current.finishedAt !== null);

    expect(run.status).toBe('succeeded');
    expect(await repliesOf(runId)).toEqual([
      expect.stringContaining('Finished after the reset, resume note given.'),
    ]);
    const types = await eventTypes(t.db, runId);
    expect(types.filter((type) => type === 'RUN_STARTED')).toHaveLength(2);
    expect(types.filter((type) => type === 'RUN_FINISHED')).toHaveLength(1);
    expect(types).not.toContain('RUN_ERROR');
  });

  it('resumes from the saved prompt without handing off to a mentioned Spark again', async () => {
    await newSpark(t, 'Pip');
    const runId = await message('@Pip check the importer', true);
    const chat = await t.db.query<{ conversation_id: string }>(
      'SELECT conversation_id FROM runs WHERE id = $1',
      [runId],
    );
    const mentionable = await mentionableSparks(t.db, chat.rows[0]!.conversation_id);
    expect(mentionable.map((spark) => spark.name)).toContain('Pip');
    await t.db.query(`UPDATE runs SET usage_waits = 1, usage_wait_prompt = $2 WHERE id = $1`, [
      runId,
      'The saved prompt after the hand-off #usagelimitonce',
    ]);
    startClaude(limitFixture(new Date(Date.now() + 2 * HOUR)));

    const run = await settled(runId, (current) => current.finishedAt !== null);

    expect(run.status).toBe('succeeded');
    const children = await t.db.query('SELECT 1 FROM runs WHERE parent_run_id = $1', [runId]);
    expect(children.rowCount).toBe(0);
    expect(await repliesOf(runId)).toEqual([
      expect.stringContaining('Finished after the reset, resume note missing.'),
    ]);
  });
});
