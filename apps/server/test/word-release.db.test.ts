import { APPROVAL_REQUESTED } from '@spark-outpost/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { agentForm } from '../src/agents/acp/elicitation-form.ts';
import type { Provider, ProviderOutput, ProviderTurn } from '../src/providers/provider.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { proposeAction } from '../src/spark-mcp/actions/confirm.ts';
import { startWorker, type Worker } from '../src/workflow/worker.ts';
import { commandRequest } from './approval-support.ts';
import { codexQuestion } from './fake-acp-questions.ts';
import { toolDeps } from './spark-mcp-support.ts';
import { createTestDb, type TestDb } from './support.ts';
import {
  allowOnce,
  driveToEnd,
  gitRepo,
  leaveCards,
  openChat,
  removeRepo,
  repliesOf,
  sendMessage,
  type Answerer,
  type MessageOptions,
} from './turn-support.ts';

const SENTENCE = 'I need your word first.';
const REST = '\n\nThanks.';

let t: TestDb;
let root: string;
let worker: Worker | null = null;

beforeEach(async () => {
  t = await createTestDb();
  root = await gitRepo();
});

afterEach(async () => {
  await worker?.stop();
  worker = null;
  await t.cleanup();
  await removeRepo(root);
});

function startAsking(ask: (turn: ProviderTurn) => Promise<unknown>) {
  const provider: Provider = {
    name: 'scripted',
    async *run(turn): AsyncGenerator<ProviderOutput> {
      yield { kind: 'text_delta', delta: SENTENCE };
      await ask(turn);
      yield { kind: 'text_delta', delta: REST };
    },
  };
  worker = startWorker({
    db: t.db,
    runStore: pgRunStore(t.db),
    providers: new Map([[provider.name, provider]]),
    leaseSeconds: 30,
    pollMs: 20,
    cancelPollMs: 20,
    approvalPollMs: 20,
  });
}

async function saidBeforeCard(runId: string): Promise<string | null> {
  const { rows } = await t.db.query<{ said: string | null }>(
    `SELECT string_agg(payload->>'delta', '' ORDER BY seq) AS said
     FROM run_events
     WHERE run_id = $1 AND type = 'TEXT_MESSAGE_CONTENT' AND seq < (
       SELECT min(seq) FROM run_events WHERE run_id = $1 AND payload->>'name' = $2
     )`,
    [runId, APPROVAL_REQUESTED],
  );
  return rows[0]?.said ?? null;
}

async function expectWholeSentence(answer: Answerer, options: MessageOptions = {}) {
  const conversationId = await openChat(t, { root });
  const runId = await sendMessage(t, conversationId, 'Go on', { provider: 'scripted', ...options });
  const { run, asked } = await driveToEnd(t, conversationId, runId, answer);
  expect(run.status).toBe('succeeded');
  expect(await saidBeforeCard(runId)).toBe(SENTENCE);
  expect(await repliesOf(t, runId)).toEqual([SENTENCE + REST]);
  return asked;
}

describe('the whole sentence is stored before a card, with no tool start between them', () => {
  it('for an approval', async () => {
    startAsking((turn) => turn.approvals!.review(commandRequest(root, 'make deploy'), turn.signal));
    const asked = await expectWholeSentence(allowOnce, { permission: 'do', agentMode: 'default' });
    expect(asked.map((card) => card.kind)).toEqual(['execute']);
  });

  it('for a question', async () => {
    const form = agentForm(codexQuestion('session'));
    const question = { toolCallId: 'ask', rpcId: null, agent: 'Codex', form };
    startAsking((turn) => turn.questions!.ask(question, turn.signal, new AbortController().signal));
    const asked = await expectWholeSentence(() => ({ optionId: 'finish' }));
    expect(asked.map((card) => card.kind)).toEqual(['clarify']);
  });

  it("for a Spark tool's confirm card", async () => {
    startAsking(async (turn) => {
      const scope = turn.sparkScope!;
      const action = { action: 'github_read', repo: null, what: 'the open issues' } as const;
      const proposed = await proposeAction({ deps: toolDeps(t), scope }, action, {
        alwaysAsk: true,
      });
      expect(proposed.outcome).toBe('waiting_for_user');
    });
    await expectWholeSentence(leaveCards);
  });
});
