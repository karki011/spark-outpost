import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertChatAsk, markChatAskDelivered } from '../src/persistence/chat-asks.ts';
import { deleteConversation } from '../src/persistence/conversation-actions.ts';
import { nextCheckDeadline } from '../src/persistence/thread-checks.ts';
import { getThread, threadRows } from '../src/persistence/threads.ts';
import { runCommand } from '../src/setup/command.ts';
import { memorySecretStore } from '../src/setup/secrets.ts';
import { CHECK_STOPPED } from '../src/threads/checks/settle.ts';
import { endOpenChecks, SKIPPED_BY_YOU, skipCheck } from '../src/threads/checks/skip.ts';
import { THREAD_ARCHIVED } from '../src/threads/checks/step.ts';
import { deliveryPass } from '../src/threads/delivery.ts';
import { RESULT_NUDGES_MAX } from '../src/threads/result-nudge.ts';
import { chatTarget } from '../src/workflow/queue-drain.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import { finishTurn, turnsOf } from './chat-ask-fixtures.ts';
import { stackAtAutomatic, type Stack } from './stacked-thread-fixtures.ts';
import { createTestDb, type TestDb } from './support.ts';
import { asksOf } from './thread-report-fixtures.ts';
import { connectAgents } from './turn-worker.ts';

const REVIEWER = { provider: 'codex', model: 'gpt-6-astra' };
const FIX_REPLY = [
  'Fixed the day.',
  'Result: done',
  'Changed: notes.txt',
  'Proof: read it back',
  'Risks: None',
  'Blockers: None',
].join('\n');

let t: TestDb;
let base: string;

beforeAll(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-thread-check-')));
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

beforeEach(async () => {
  t = await createTestDb({ workPlace: 'worktree' });
  await connectAgents(t);
  await profile({ thread_reviewer: JSON.stringify(REVIEWER) });
});

afterEach(async () => {
  await t.cleanup();
});

async function profile(values: Record<string, unknown>): Promise<void> {
  const [column] = Object.keys(values);
  await t.db.query(
    `INSERT INTO profiles (workspace_id, ${column}) VALUES ($1, $2)
     ON CONFLICT (workspace_id) DO UPDATE SET ${column} = $2`,
    [t.workspaceId, values[column!]],
  );
}

function pass(): Promise<void> {
  return deliveryPass(t.db, chatTarget(t.db), {
    ship: {
      db: t.db,
      workspaceId: t.workspaceId,
      secrets: memorySecretStore(),
      runCommand,
      fetch,
      locateGh: async () => null,
      branchPrefix: 'spark',
    },
  });
}

async function asTaskTurn(stack: Stack): Promise<{ api: string; runId: string; askId: string }> {
  const api = stack.base.conversationId!;
  const [turn] = await turnsOf(t, api);
  const askId = randomUUID();
  await insertChatAsk(t.db, {
    id: askId,
    workspaceId: t.workspaceId,
    kind: 'task',
    fromConversationId: stack.parent,
    fromRunId: null,
    fromTitle: 'Parent',
    toConversationId: api,
    body: 'Build the API.',
    replyTo: null,
    wantsReply: true,
  });
  await markChatAskDelivered(t.db, askId, 'turn', turn!.id);
  await t.db.query('UPDATE chat_asks SET result_nudges = $2 WHERE id = $1', [
    askId,
    RESULT_NUDGES_MAX,
  ]);
  await t.db.query('UPDATE threads SET task_ask_id = $2 WHERE conversation_id = $1', [api, askId]);
  return { api, runId: turn!.id, askId };
}

interface CheckRow {
  round: string;
  state: string;
  run_id: string | null;
  chat_id: string | null;
  snapshot_ref: string | null;
}

async function checksOf(askId: string): Promise<CheckRow[]> {
  const { rows } = await t.db.query<CheckRow>(
    `SELECT round, state, run_id, chat_id, snapshot_ref FROM thread_checks
     WHERE task_ask_id = $1 ORDER BY created_at`,
    [askId],
  );
  return rows;
}

async function checkRunOf(row: CheckRow) {
  const { rows } = await t.db.query<{
    provider: string;
    model: string;
    mode: string;
    review: boolean;
    kind: string;
    path: string;
  }>(
    `SELECT r.provider, r.model, r.mode, COALESCE((r.route->'spark'->>'review')::boolean, false)
       AS review, c.kind, cw.path
     FROM runs r JOIN conversations c ON c.id = r.conversation_id
     JOIN chat_worktrees cw ON cw.conversation_id = c.id AND cw.removed_at IS NULL
     WHERE r.id = $1`,
    [row.run_id],
  );
  return rows[0]!;
}

async function started(chat: string): Promise<boolean> {
  return (await getThread(t.db, chat))?.startedAt != null;
}

async function setUp(name: string) {
  const stack = await stackAtAutomatic(t, base, name);
  return { stack, ...(await asTaskTurn(stack)) };
}

describe('checking a thread before its report', { timeout: 120_000 }, () => {
  it('has another model review a read-only copy of the work, then reports it passed', async () => {
    const { stack, askId } = await setUp('passed');

    await pass();
    await pass();

    const [check, ...more] = await checksOf(askId);
    expect(more).toEqual([]);
    expect(check).toMatchObject({ round: 'check', state: 'running' });
    const run = await checkRunOf(check!);
    expect(run).toMatchObject({ ...REVIEWER, mode: 'ask', review: true, kind: 'crew' });
    expect((await loadRunInput(t.db, check!.run_id!)).reviewRun).toBe(true);
    expect(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: run.path }).toString().trim()).toBe(
      check!.snapshot_ref,
    );
    const repo = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: run.path })
      .toString()
      .trim();
    expect(await asksOf(t, stack.parent, 'report')).toEqual([]);
    expect(await started(stack.web)).toBe(false);

    await finishTurn(t, check!.run_id!, 'succeeded', 'Looks right.\n\nVerdict: pass');
    await pass();

    const [sent] = await asksOf(t, stack.parent, 'report');
    expect(sent?.report?.check).toMatchObject({
      verdict: 'passed',
      reviewer: { label: '6 Astra' },
    });
    expect(sent?.body).toContain('Check: Checked by 6 Astra · no blocking problems');
    expect(sent?.body).toContain('checked by 6 Astra');
    expect(sent?.report?.status).not.toBe('working');
    expect(existsSync(run.path)).toBe(false);
    const branches = execFileSync('git', [
      '--git-dir',
      repo,
      'branch',
      '--list',
      'spark/thread-check-*',
    ]);
    expect(branches.toString().trim()).toBe('');
    expect((await checksOf(askId))[0]).toMatchObject({ state: 'done', chat_id: null });
    expect(await started(stack.web)).toBe(true);
  });

  it('sends one fix round for blocking problems, confirms it, and reports them fixed', async () => {
    const { stack, api, askId, runId } = await setUp('fixed');
    await pass();
    const [check] = await checksOf(askId);
    await finishTurn(
      t,
      check!.run_id!,
      'succeeded',
      '[High] notes.txt:1 Shows the wrong day.\n[Low] Rename x.\n\nVerdict: findings',
    );

    await pass();

    const turns = await turnsOf(t, api);
    const fix = turns.find((turn) => turn.id !== runId)!;
    const { rows } = await t.db.query<{ content: string; spark_note: boolean; ask_run: string }>(
      `SELECT m.content, r.spark_note, a.run_id AS ask_run FROM runs r
       JOIN messages m ON m.id = r.user_message_id JOIN chat_asks a ON a.id = $2
       WHERE r.id = $1`,
      [fix.id, askId],
    );
    expect(rows[0]).toMatchObject({ spark_note: true, ask_run: fix.id });
    const stated = await t.db.query('SELECT stated_result FROM chat_asks WHERE id = $1', [askId]);
    expect(stated.rows[0]).toEqual({ stated_result: null });
    expect(rows[0]?.content).toContain('- [High] notes.txt:1 Shows the wrong day.');
    expect(rows[0]?.content).not.toContain('Rename x.');
    await pass();
    expect(await turnsOf(t, api)).toHaveLength(turns.length);
    expect(await asksOf(t, stack.parent, 'report')).toEqual([]);

    await finishTurn(t, fix.id, 'succeeded', FIX_REPLY);
    await t.db.query('UPDATE runs SET snapshot_end_ref = $2 WHERE id = $1', [
      fix.id,
      check!.snapshot_ref,
    ]);
    await pass();
    const confirm = (await checksOf(askId))[1];
    expect(confirm).toMatchObject({ round: 'confirm', state: 'running' });
    expect(await asksOf(t, stack.parent, 'report')).toEqual([]);

    await finishTurn(t, confirm!.run_id!, 'succeeded', 'All settled.\n\nVerdict: pass');
    await pass();

    const [sent] = await asksOf(t, stack.parent, 'report');
    expect(sent?.report?.check).toMatchObject({ verdict: 'fixed', found: 1, open: [] });
    expect(sent?.body).toContain('Check: Checked by 6 Astra · 1 problem fixed in one round');
    expect(sent?.body).toContain('- [Low] Rename x.');
    expect(sent?.body).toContain('Changed: notes.txt');
  });

  it('reports blocking problems open instead of sending a fix to an archived thread', async () => {
    const { stack, api, askId, runId } = await setUp('archived');
    await pass();
    const [check] = await checksOf(askId);
    await finishTurn(
      t,
      check!.run_id!,
      'succeeded',
      '[High] notes.txt:1 Wrong day.\nVerdict: findings',
    );
    await t.db.query('UPDATE conversations SET archived_at = now() WHERE id = $1', [api]);

    await pass();

    expect((await turnsOf(t, api)).map((turn) => turn.id)).toEqual([runId]);
    const [sent] = await asksOf(t, stack.parent, 'report');
    expect(sent?.report?.check).toMatchObject({ verdict: 'open', reason: THREAD_ARCHIVED });
  });

  it('reports blocking problems open when the thread is stopped before its fix is sent', async () => {
    const { stack, api, askId, runId } = await setUp('stopped-fix');
    await pass();
    const [check] = await checksOf(askId);
    await finishTurn(
      t,
      check!.run_id!,
      'succeeded',
      '[High] notes.txt:1 Wrong day.\nVerdict: findings',
    );
    await t.db.query(
      `INSERT INTO chat_queue (id, conversation_id, position, content) VALUES ($1, $2, 1, 'Later')`,
      [randomUUID(), api],
    );
    await pass();
    expect((await turnsOf(t, api)).map((turn) => turn.id)).toEqual([runId]);
    const [waiting] = await threadRows(t.db, stack.parent).then((rows) =>
      rows.filter((row) => row.id === api),
    );
    expect(waiting).toMatchObject({ checkRunning: true, why: 'Waiting to fix 1 problem' });
    expect(await nextCheckDeadline(t.db)).not.toBeNull();

    expect(await endOpenChecks(t.db, t.workspaceId, api, CHECK_STOPPED)).toBe(true);
    await pass();

    const [sent] = await asksOf(t, stack.parent, 'report');
    expect(sent?.report?.check).toMatchObject({ verdict: 'open', reason: CHECK_STOPPED });
  });

  it('ends the fix round on a nudge that follows a fix reply with no result', async () => {
    const { api, askId, runId } = await setUp('nudged');
    await pass();
    const [check] = await checksOf(askId);
    await finishTurn(
      t,
      check!.run_id!,
      'succeeded',
      '[High] notes.txt:1 Wrong day.\nVerdict: findings',
    );
    await pass();
    const fix = (await turnsOf(t, api)).find((turn) => turn.id !== runId)!;
    await t.db.query('UPDATE chat_asks SET result_nudges = $2 WHERE id = $1', [
      askId,
      RESULT_NUDGES_MAX - 1,
    ]);

    await finishTurn(t, fix.id, 'succeeded', 'I changed it.');
    await pass();

    const nudge = (await turnsOf(t, api)).find((turn) => ![runId, fix.id].includes(turn.id))!;
    expect(nudge).toBeDefined();
    expect(await checksOf(askId)).toHaveLength(1);
    await finishTurn(t, nudge.id, 'succeeded', FIX_REPLY);
    await t.db.query('UPDATE runs SET snapshot_end_ref = $2 WHERE id = $1', [
      nudge.id,
      check!.snapshot_ref,
    ]);
    await pass();

    expect((await checksOf(askId))[1]).toMatchObject({ round: 'confirm', state: 'running' });
  });

  it('removes the reviewer’s chat and copy when the thread is deleted during its check', async () => {
    const { api, askId } = await setUp('deleted');
    await pass();
    const [check] = await checksOf(askId);
    const run = await checkRunOf(check!);

    await deleteConversation(t.db, t.workspaceId, api);
    await t.db.query(
      `UPDATE chat_worktrees SET created_at = now() - interval '5 minutes'
       WHERE conversation_id = $1`,
      [check!.chat_id],
    );
    await pass();

    expect(await checksOf(askId)).toEqual([]);
    expect(existsSync(run.path)).toBe(false);
    const { rowCount } = await t.db.query('SELECT 1 FROM conversations WHERE id = $1', [
      check!.chat_id,
    ]);
    expect(rowCount).toBe(0);
  });

  it('checks a turn whose kept files are not recorded yet when its report is due', async () => {
    const { api, askId } = await setUp('unrecorded');
    await t.db.query(
      'DELETE FROM task_outcomes WHERE run_id IN (SELECT id FROM runs WHERE conversation_id = $1)',
      [api],
    );

    await pass();

    expect(await checksOf(askId)).toMatchObject([{ round: 'check', state: 'running' }]);
  });

  it('reports the work as not checked when the check run is stopped', async () => {
    const { stack, askId } = await setUp('stopped');
    await pass();
    const [check] = await checksOf(askId);

    await finishTurn(t, check!.run_id!, 'cancelled');
    await pass();

    const [sent] = await asksOf(t, stack.parent, 'report');
    expect(sent?.report?.check).toMatchObject({ verdict: 'not_checked', reason: CHECK_STOPPED });
    expect(sent?.body).toContain(`Check: Not checked · ${CHECK_STOPPED}`);
    expect(sent?.body).toContain('not checked by Spark');
  });

  it('shows the thread working while it is checked, and Skip check sends it unchecked', async () => {
    const { stack, api, askId } = await setUp('skipped');
    await pass();
    const row = (await threadRows(t.db, stack.parent)).find((entry) => entry.id === api);
    expect(row).toMatchObject({
      status: 'working',
      why: 'Checking with 6 Astra',
      checkRunning: true,
    });
    const run = await checkRunOf((await checksOf(askId))[0]!);

    await skipCheck(t.db, t.workspaceId, api);
    await pass();

    expect(existsSync(run.path)).toBe(false);
    const [sent] = await asksOf(t, stack.parent, 'report');
    expect(sent?.report?.check).toMatchObject({ verdict: 'not_checked', reason: SKIPPED_BY_YOU });
    const after = (await threadRows(t.db, stack.parent)).find((entry) => entry.id === api);
    expect(after?.checkRunning).toBeUndefined();
    expect(after?.status).not.toBe('working');
    await expect(skipCheck(t.db, t.workspaceId, api)).rejects.toThrow('not being checked');
  });

  it('reports as before when checks are turned off', async () => {
    await profile({ check_threads: false });
    const { stack, askId } = await setUp('off');

    await pass();

    expect(await checksOf(askId)).toEqual([]);
    const [sent] = await asksOf(t, stack.parent, 'report');
    expect(sent?.report?.check).toBeUndefined();
    expect(sent?.body).not.toContain('Check:');
  });
});
