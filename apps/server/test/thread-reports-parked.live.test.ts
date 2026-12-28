import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cliSignedIn } from '../src/agents/acp/agent-cli.ts';
import { insertChatAsk } from '../src/persistence/chat-asks.ts';
import { listQueue } from '../src/persistence/chat-queue.ts';
import { sendUserMessage } from '../src/persistence/conversations.ts';
import { turnObservations } from '../src/persistence/observations.ts';
import { saveConnection } from '../src/persistence/setup.ts';
import { runBackgroundWait, runWaitingOn } from '../src/persistence/subagents.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { deliverAsk } from '../src/threads/deliver-ask.ts';
import { STEERED_ASK_OBSERVATION } from '../src/threads/steered-ask.ts';
import { userText } from '../src/threads/user-asked.ts';
import { ParkedTurns } from '../src/workflow/parked-turns.ts';
import { createProviders } from '../src/workflow/providers.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import { stopRun } from '../src/workflow/stop-run.ts';
import { startWorker, type Worker } from '../src/workflow/worker.ts';
import { linkedConversation } from './approval-support.ts';
import { askNow, turnsOf } from './chat-ask-fixtures.ts';
import { createTestDb, ensureWorkerDatabase, eventually, type TestDb } from './support.ts';
import { addThread } from './thread-fixtures.ts';

const TARGET = {
  provider: 'claude',
  model: 'haiku',
  permission: 'do',
  level: 'hands-off',
  agentMode: 'bypassPermissions',
} as const;
const target = async () => ({ provider: TARGET.provider, model: TARGET.model });
const PARK_TIMEOUT_MS = 120_000;
const TURN_TIMEOUT_MS = 300_000;
const THREAD = 'Orders API';
const COMMAND_WORD = 'SLEPT-OK';
const WAITING_PROMPT = [
  `Start this shell command as a background task (run_in_background: true): sleep 75; echo ${COMMAND_WORD}`,
  'Then reply with the single word WAITING and end your reply. Do not poll, sleep, or call any tool while it runs: its completion notice reaches you by itself.',
  'While you wait, Spark may hand you a report from one of this chat’s threads. If one arrives, reply with RELAY: followed by its Result line copied verbatim, and nothing else, then go on waiting for the command.',
  'When the completion notice arrives, read the output of the command and reply with FINISHED: followed by the word it printed.',
].join('\n');
const WORKING_SECONDS = 20;
const WORKING_PROMPT = `Run this with your shell tool as an ordinary foreground call, not in the background: sleep ${WORKING_SECONDS}; echo STILL-HERE. Then reply with the word it printed.`;
const QUEUED_DWELL_MS = 8_000;
const claudeReady = (await cliSignedIn('claude')) === true;

let t: TestDb;
let worker: Worker | null = null;
const folders: string[] = [];

interface RunFacts {
  status: string;
  created: Date;
  finished: Date | null;
  model: string | null;
}

async function runFacts(runId: string): Promise<RunFacts> {
  const { rows } = await t.db.query<RunFacts>(
    `SELECT status, created_at AS created, finished_at AS finished, used_model AS model
     FROM runs WHERE id = $1`,
    [runId],
  );
  return rows[0]!;
}

async function settled(runId: string): Promise<RunFacts> {
  return eventually(async () => {
    const run = await runFacts(runId);
    return run.finished ? run : null;
  }, TURN_TIMEOUT_MS);
}

interface Said {
  text: string;
  at: Date;
}

async function saidBy(runId: string): Promise<Said[]> {
  const { rows } = await t.db.query<Said>(
    `SELECT payload->>'delta' AS text, created_at AS at FROM run_events
     WHERE run_id = $1 AND type = 'TEXT_MESSAGE_CONTENT' ORDER BY seq`,
    [runId],
  );
  return rows;
}

async function firstSaid(runId: string, word: string): Promise<Date | null> {
  let text = '';
  for (const said of await saidBy(runId)) {
    text += said.text;
    if (text.includes(word)) return said.at;
  }
  return null;
}

async function commandStarted(runId: string): Promise<boolean> {
  const { rowCount } = await t.db.query(
    "SELECT 1 FROM run_events WHERE run_id = $1 AND type = 'TOOL_CALL_START' LIMIT 1",
    [runId],
  );
  return rowCount === 1;
}

async function parkedSince(runId: string): Promise<Date | null> {
  const run = await runFacts(runId);
  if (run.status !== 'running') return null;
  if ((await runWaitingOn(t.db, runId)) === 0) return null;
  if ((await runBackgroundWait(t.db, runId)) === null) return null;
  const { rows } = await t.db.query<{ at: Date }>(
    `SELECT created_at AS at FROM run_events
     WHERE run_id = $1 AND type = 'ACTIVITY_SNAPSHOT' AND payload->>'activityType' = 'subagents'
     ORDER BY seq DESC LIMIT 1`,
    [runId],
  );
  return rows[0]?.at ?? null;
}

async function campConversation(): Promise<string> {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'spark-live-parked-')));
  folders.push(base);
  const repo = join(base, 'repo');
  execFileSync('git', ['init', '-q', repo]);
  await writeFile(join(repo, 'README.md'), '# Parked report probe\n');
  execFileSync('git', ['-C', repo, 'add', '.']);
  execFileSync('git', [
    '-C',
    repo,
    '-c',
    'user.email=t@t',
    '-c',
    'user.name=t',
    'commit',
    '-qm',
    'base',
  ]);
  return (await linkedConversation(t, repo)).conversationId;
}

async function startTurn(conversationId: string, content: string) {
  const messageId = randomUUID();
  const sent = await sendUserMessage(
    t.db,
    conversationId,
    { id: messageId, content },
    TARGET,
    t.workspaceId,
  );
  return { runId: sent.run.id, messageId };
}

async function reportFromThread(lead: string, threadId: string, body: string): Promise<string> {
  const id = randomUUID();
  await insertChatAsk(t.db, {
    id,
    workspaceId: t.workspaceId,
    kind: 'report',
    fromConversationId: threadId,
    fromRunId: null,
    fromTitle: THREAD,
    toConversationId: lead,
    body,
    replyTo: null,
    wantsReply: false,
  });
  expect(await deliverAsk(t.db, id, target)).toBe('queued');
  return id;
}

const queuedIds = async (conversationId: string) =>
  (await listQueue(t.db, conversationId)).map((item) => item.id);

const seconds = (from: Date, to: Date | null) =>
  to ? Math.round((to.getTime() - from.getTime()) / 100) / 10 : null;

beforeAll(async () => {
  if (!claudeReady) return;
  await ensureWorkerDatabase();
  t = await createTestDb();
  await saveConnection(t.db, t.workspaceId, 'claude', {
    method: 'cli',
    detail: 'live',
    summary: '',
    models: [],
  });
  worker = startWorker({
    db: t.db,
    runStore: pgRunStore(t.db),
    providers: createProviders('acp'),
    leaseSeconds: 30,
    parked: new ParkedTurns(),
    pollMs: 100,
    approvalPollMs: 200,
  });
});

afterAll(async () => {
  if (!claudeReady) return;
  await worker?.stop();
  await t.cleanup();
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })));
});

describe.skipIf(!claudeReady)(
  'a thread report reaching a camp conversation, with real Claude',
  () => {
    it('is handed to the lead while its turn is parked on a background command', async () => {
      const lead = await campConversation();
      const threadId = await addThread(t, lead, THREAD);
      const token = `PELICAN-${randomUUID().slice(0, 8).toUpperCase()}`;
      const { runId, messageId } = await startTurn(lead, WAITING_PROMPT);

      const parkedAt = await eventually(() => parkedSince(runId), PARK_TIMEOUT_MS);
      const background = await runBackgroundWait(t.db, runId);
      const report = await reportFromThread(
        lead,
        threadId,
        `Status: Done\nResult: The codeword is ${token}.\nChanged: totals are in cents`,
      );

      const steered = await eventually(async () => {
        const ask = await askNow(t, report);
        return ask.deliveredAs === 'steer' ? ask : null;
      }, 60_000);
      const whenSteered = await runFacts(runId);
      const relayedAt = await eventually(() => firstSaid(runId, token), 120_000);
      const whenRelayed = await runFacts(runId);
      const run = await settled(runId);

      const text = (await saidBy(runId)).map((said) => said.text).join('');
      const turns = await turnsOf(t, lead);
      const input = await loadRunInput(t.db, runId);
      const observations = await turnObservations(t.db, runId);
      console.log('report handed to a parked turn', {
        model: run.model,
        background,
        ask: {
          id: steered.id,
          kind: steered.kind,
          deliveredAs: steered.deliveredAs,
          runId: steered.runId,
          sameRun: steered.runId === runId,
          steeredAt: steered.steeredAt?.time,
          settledAt: steered.settledAt,
        },
        secondsFromStart: {
          parked: seconds(run.created, parkedAt),
          handed: steered.steeredAt ? seconds(run.created, new Date(steered.steeredAt.time)) : null,
          relayed: seconds(run.created, relayedAt),
          ended: seconds(run.created, run.finished),
        },
        statusWhenSteered: whenSteered.status,
        statusWhenRelayed: whenRelayed.status,
        status: run.status,
        text,
        turns: turns.map(({ id, source, status }) => ({ id, source, status })),
        observations,
      });

      expect(background).toMatchObject({ tasks: 1 });
      expect(steered).toMatchObject({ runId, deliveredAs: 'steer' });
      expect(whenSteered.finished).toBeNull();
      expect(whenRelayed.finished).toBeNull();
      expect(relayedAt.getTime()).toBeLessThan(run.finished!.getTime());
      expect(text).toContain(token);
      expect(text.indexOf(token)).toBeLessThan(text.lastIndexOf(COMMAND_WORD));
      expect(run.status).toBe('succeeded');
      expect(await queuedIds(lead)).toEqual([]);
      expect(turns).toHaveLength(1);
      expect(turns[0]).toMatchObject({ id: runId, user_message_id: messageId });
      expect(turns[0]!.source).not.toBe('chat');
      expect(input.chatAsk ?? null).toBeNull();
      expect(userText(input)).toBe(WAITING_PROMPT);
      expect(observations).toContainEqual(STEERED_ASK_OBSERVATION);
    }, 480_000);

    it('stays queued while the lead is working, and starts the next turn', async () => {
      const lead = await campConversation();
      const threadId = await addThread(t, lead, THREAD);
      const { runId } = await startTurn(lead, WORKING_PROMPT);

      await eventually(() => commandStarted(runId), PARK_TIMEOUT_MS);
      const report = await reportFromThread(
        lead,
        threadId,
        'Status: Done\nResult: Nothing to add.',
      );
      await new Promise((resolve) => setTimeout(resolve, QUEUED_DWELL_MS));
      const whileWorking = {
        run: await runFacts(runId),
        queue: await queuedIds(lead),
        ask: await askNow(t, report),
        wait: await runBackgroundWait(t.db, runId),
      };
      const run = await settled(runId);
      const atTurnEnd = await askNow(t, report);
      const next = await eventually(async () => {
        const ask = await askNow(t, report);
        return ask.deliveredAs === 'turn' ? ask : null;
      }, 60_000);
      if (next.runId) await stopRun(t.db, next.runId);
      const turns = await turnsOf(t, lead);
      console.log('report filed while the lead works', {
        model: run.model,
        whileWorking: {
          status: whileWorking.run.status,
          queued: whileWorking.queue.includes(report),
          deliveredAs: whileWorking.ask.deliveredAs,
          backgroundWait: whileWorking.wait,
        },
        deliveredAsAtTurnEnd: atTurnEnd.deliveredAs,
        deliveredAs: next.deliveredAs,
        turnSeconds: seconds(run.created, run.finished),
        turns: turns.map(({ id, source, status }) => ({ id, source, status })),
      });

      expect(whileWorking.run.finished).toBeNull();
      expect(whileWorking.wait).toBeNull();
      expect(whileWorking.queue).toEqual([report]);
      expect(whileWorking.ask).toMatchObject({ deliveredAs: null, runId: null });
      expect(run.status).toBe('succeeded');
      expect(atTurnEnd.deliveredAs).not.toBe('steer');
      expect(next.runId).not.toBe(runId);
      expect(turns).toHaveLength(2);
      expect(turns[1]).toMatchObject({ id: next.runId, source: 'chat', user_message_id: report });
      expect(await turnObservations(t.db, runId)).not.toContainEqual(STEERED_ASK_OBSERVATION);
      if (next.runId) await settled(next.runId);
    }, 480_000);
  },
);
