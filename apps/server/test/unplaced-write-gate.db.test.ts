import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { createApprovalGate } from '../src/workflow/approval-gate.ts';
import { ApprovalWaiters } from '../src/workflow/approval-waiters.ts';
import { commandRequest, doRun, recordingAppend } from './approval-support.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';

const UNREAD = 'python3 "$(pwd)/build.py" ~/data > out.txt';
const UNPLACED_REASON = 'Spark could not tell where this command writes, so it asks';

let t: TestDb;
let root: string;

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'spark-unplaced-')));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

function useRules(permissions: Record<string, string[]>) {
  return writeFile(process.env.SPARK_RULES_FILE!, JSON.stringify({ permissions }));
}

function gateFor(runId: string, provider: string, mode: string) {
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
  const { rows } = await t.db.query<{ status: string; reason: string | null }>(
    'SELECT status, reason FROM approvals WHERE run_id = $1',
    [runId],
  );
  return rows;
}

async function asked(provider: string, mode: string, command: string) {
  const run = await doRun(t, root, 'go', 'full-auto');
  const controller = new AbortController();
  const answer = gateFor(run.runId, provider, mode).review(
    commandRequest(root, command),
    controller.signal,
  );
  const pending = await eventually(async () => {
    const [card] = await cards(run.runId);
    return card?.status === 'pending' ? card : null;
  });
  controller.abort();
  await answer;
  return pending.reason;
}

describe('a command Spark cannot read at the approval gate', () => {
  it.each([
    ['claude', 'bypassPermissions'],
    ['codex', 'agent-full-access'],
  ])('runs without a card in %s %s when no rule names WriteOutside', async (provider, mode) => {
    await useRules({});
    const run = await doRun(t, root, 'go', 'full-auto');
    const answer = await gateFor(run.runId, provider, mode).review(
      commandRequest(root, UNREAD),
      new AbortController().signal,
    );
    expect(answer).toMatchObject({ allowed: true });
    expect(await cards(run.runId)).toMatchObject([{ status: 'allowed' }]);
  });

  it.each([
    ['claude', 'auto'],
    ['codex', 'agent'],
  ])('asks in %s %s when no rule names WriteOutside', async (provider, mode) => {
    await useRules({});
    expect(await asked(provider, mode, UNREAD)).toBe(UNPLACED_REASON);
  });

  it('asks in the most permissive mode when a rule asks', async () => {
    await useRules({ ask: ['WriteOutside'] });
    expect(await asked('claude', 'bypassPermissions', UNREAD)).toBe(UNPLACED_REASON);
    expect(await asked('codex', 'agent-full-access', UNREAD)).toBe(UNPLACED_REASON);
  });

  it('asks in the most permissive mode before a write to a known path outside', async () => {
    await useRules({});
    expect(await asked('claude', 'bypassPermissions', 'cp notes.txt /etc/notes.txt')).toBe(
      'This changes /etc/notes.txt, which is outside the camp folders',
    );
  });
});
