import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { decideApproval, getApproval } from '../src/persistence/approvals.ts';
import { createApprovalGate, type GateDeps } from '../src/workflow/approval-gate.ts';
import { ApprovalWaiters } from '../src/workflow/approval-waiters.ts';
import { DENIAL_STREAK_NOTE, UNATTENDED_NEVER_WAITS } from '../src/workflow/card-waits.ts';
import { commandRequest, doRun, recordingAppend } from './approval-support.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';

let t: TestDb;
let root: string;

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'spark-card-waits-')));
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

function gateFor(runId: string, deps: Partial<GateDeps>) {
  const waiters = new ApprovalWaiters();
  const gate = createApprovalGate({
    runStore: pgRunStore(t.db),
    runId,
    provider: 'claude',
    mode: 'default',
    append: recordingAppend().append,
    waiters,
    pollMs: 20,
    onTimeout: () => undefined,
    backup: async () => undefined,
    ...deps,
  });
  return { gate, waiters };
}

function pendingIn(runId: string) {
  return eventually(async () => {
    const { rows } = await t.db.query<{ id: string }>(
      `SELECT id FROM approvals WHERE run_id = $1 AND status = 'pending'`,
      [runId],
    );
    return rows[0]?.id ?? null;
  });
}

describe('a workflow step started by a schedule or a trigger', () => {
  it('refuses at once what it would have asked about', async () => {
    const run = await doRun(t, root);
    const { gate } = gateFor(run.runId, { unattended: true });
    const answer = await gate.review(
      commandRequest(root, 'pnpm build'),
      new AbortController().signal,
    );
    expect(answer).toMatchObject({ outcome: 'selected', allowed: false });
    const { rows } = await t.db.query<{ id: string; status: string; decided_by: string }>(
      'SELECT id, status, decided_by FROM approvals WHERE run_id = $1',
      [run.runId],
    );
    expect(rows.map((row) => [row.status, row.decided_by])).toEqual([['denied', 'policy']]);
    expect((await getApproval(t.db, rows[0]!.id))?.reason).toMatch(
      new RegExp(`^${UNATTENDED_NEVER_WAITS.replaceAll('.', '\\.')}`),
    );
  });

  it('still shows a card when the run was started by hand', async () => {
    const run = await doRun(t, root);
    const { gate } = gateFor(run.runId, {});
    const controller = new AbortController();
    const answer = gate.review(commandRequest(root, 'pnpm build'), controller.signal);
    expect(await pendingIn(run.runId)).toEqual(expect.any(String));
    controller.abort();
    await answer;
  });
});

describe('cards the user refuses in a row', () => {
  it('steers one note on the third refusal and counts again after an allow', async () => {
    const run = await doRun(t, root);
    const notes: string[] = [];
    const { gate, waiters } = gateFor(run.runId, {
      steerNote: async (note) => notes.push(note),
    });
    const answered = async (optionId: string, index: number) => {
      const request = commandRequest(root, 'pnpm build', `call-${index}`);
      const answer = gate.review(request, new AbortController().signal);
      const id = await pendingIn(run.runId);
      await decideApproval(t.db, t.workspaceId, id, { optionId, scope: 'once' });
      waiters.notify(id);
      return answer;
    };
    const choices = ['reject', 'reject', 'allow', 'reject', 'reject'];
    for (const [index, choice] of choices.entries()) await answered(choice, index);
    expect(notes).toEqual([]);
    await answered('reject', 5);
    expect(notes).toEqual([DENIAL_STREAK_NOTE]);
    await answered('reject', 6);
    expect(notes).toEqual([DENIAL_STREAK_NOTE]);
  });
});
