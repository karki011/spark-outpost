import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NEVER_ASK_NOT_OFFERED,
  setNeverAsk,
  sparkRules,
  sparkRulesForRun,
  SparkRulesInputError,
} from '../src/persistence/spark-rules.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { RECOMMENDED_RULES } from '../src/spark-rules/recommended.ts';
import { NEVER_ASK_LISTS } from '../src/spark-rules/rules-file.ts';
import { createApprovalGate } from '../src/workflow/approval-gate.ts';
import { ApprovalWaiters } from '../src/workflow/approval-waiters.ts';
import { commandRequest, doRun, recordingAppend } from './approval-support.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';

const OUTSIDE_DELETE = 'rm -rf /etc/spark-never-ask-test';
const STOPPED_BY_RECOMMENDED = [
  OUTSIDE_DELETE,
  'cp notes.txt /etc/notes.txt',
  'cp notes.txt "$HOME/.zshrc.$(date +%s)"',
  'echo KEY=1 > .env',
  'echo x > AGENTS.md',
  'git config user.name someone',
  'git push --force-with-lease origin feature',
  'aws s3 rm s3://fake/test',
  'slackcli messages send --recipient-id=C1 --message=Hello',
];

let t: TestDb;
let root: string;

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'spark-never-ask-')));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await t.cleanup();
});

function gateFor(runId: string, provider = 'claude', mode = 'bypassPermissions') {
  return createApprovalGate({
    runStore: pgRunStore(t.db),
    runId,
    provider,
    mode,
    append: recordingAppend().append,
    waiters: new ApprovalWaiters(),
    pollMs: 20,
    onTimeout: () => undefined,
    backup: async () => undefined,
  });
}

async function cards(runId: string) {
  const { rows } = await t.db.query<{
    status: string;
    reason: string | null;
    decided_by: string | null;
  }>('SELECT status, reason, decided_by FROM approvals WHERE run_id = $1', [runId]);
  return rows;
}

async function reviewed(command: string, provider?: string, mode?: string) {
  const run = await doRun(t, root, 'go', 'full-auto');
  const answer = await gateFor(run.runId, provider, mode).review(
    commandRequest(root, command),
    new AbortController().signal,
  );
  return { answer, cards: await cards(run.runId) };
}

async function stopped(command: string) {
  const run = await doRun(t, root, 'go', 'full-auto');
  const controller = new AbortController();
  const answer = gateFor(run.runId).review(commandRequest(root, command), controller.signal);
  const card = await eventually(async () => (await cards(run.runId))[0] ?? null);
  controller.abort();
  await answer;
  return card;
}

describe('Never ask', () => {
  it('is off until it is turned on', async () => {
    expect(await sparkRules()).toMatchObject({ neverAsk: false, neverAskOffered: true });
    const run = await doRun(t, root);
    expect(await sparkRulesForRun(t.db, run.runId)).not.toHaveProperty('withoutNeverAsk');
    expect(await stopped(OUTSIDE_DELETE)).toMatchObject({ status: 'pending' });
  });

  it.each(STOPPED_BY_RECOMMENDED)('runs without a card once on: %s', async (command) => {
    expect(await stopped(command)).not.toMatchObject({ status: 'allowed' });
    await setNeverAsk(true);
    const { answer, cards: recorded } = await reviewed(command);
    expect(answer).toMatchObject({ allowed: true });
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ status: 'allowed', decided_by: 'level' });
  });

  it('runs in Codex Full access too', async () => {
    await setNeverAsk(true);
    const { answer } = await reviewed(OUTSIDE_DELETE, 'codex', 'agent-full-access');
    expect(answer).toMatchObject({ allowed: true });
  });

  it('records what your rules alone would have done', async () => {
    await setNeverAsk(true);
    const { answer, cards: recorded } = await reviewed(OUTSIDE_DELETE);
    expect(answer).toMatchObject({
      allowed: true,
      note: `Allowed \`${OUTSIDE_DELETE}\` (Never ask is on)`,
    });
    expect(recorded[0]?.reason).toBe(
      'Never ask is on, so this ran without a card. Your rules alone: This deletes /etc/spark-never-ask-test, which is outside the camp folders',
    );
    const plain = await reviewed('rm -rf build');
    expect(plain.cards[0]).toMatchObject({ status: 'allowed', reason: null });
  });

  it('gives the run every rule allowed and keeps your own rules beside it', async () => {
    await setNeverAsk(true);
    const run = await doRun(t, root);
    const context = await sparkRulesForRun(t.db, run.runId);
    expect(context.rules.user).toEqual(NEVER_ASK_LISTS);
    expect(context.withoutNeverAsk).toEqual(RECOMMENDED_RULES);
  });

  it('still asks and refuses where the company file does', async () => {
    await writeFile(
      process.env.SPARK_MANAGED_RULES_FILE!,
      JSON.stringify({ permissions: { ask: ['WriteOutside'], deny: ['Push(force)'] } }),
    );
    await setNeverAsk(true);
    expect(await stopped(OUTSIDE_DELETE)).toMatchObject({
      status: 'pending',
      reason: 'This deletes /etc/spark-never-ask-test, which is outside the camp folders',
    });
    expect(await stopped('git push --force-with-lease origin feature')).toMatchObject({
      status: 'denied',
      decided_by: 'policy',
    });
  });

  it('asks again once it is turned off, with your rules as they were', async () => {
    await setNeverAsk(true);
    expect(await setNeverAsk(false)).toMatchObject({ neverAsk: false });
    expect(await stopped(OUTSIDE_DELETE)).toMatchObject({ status: 'pending' });
    const file = JSON.parse(await readFile(process.env.SPARK_RULES_FILE!, 'utf8')) as object;
    expect(file).not.toHaveProperty('neverAsk');
  });

  it('cannot be turned on on Hosted Spark, and a file that says so is ignored there', async () => {
    vi.stubEnv('SPARK_DEPLOYMENT', 'hosted');
    await expect(setNeverAsk(true)).rejects.toThrow(
      new SparkRulesInputError(NEVER_ASK_NOT_OFFERED),
    );
    vi.unstubAllEnvs();
    await setNeverAsk(true);
    vi.stubEnv('SPARK_DEPLOYMENT', 'hosted');
    expect(await sparkRules()).toMatchObject({ neverAsk: false, neverAskOffered: false });
    expect(await stopped(OUTSIDE_DELETE)).toMatchObject({ status: 'pending' });
  });
});
