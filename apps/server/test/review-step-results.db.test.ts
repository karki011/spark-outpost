import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AtlassianReadAction, MacUseAppAction } from '@spark-outpost/contracts';
import { getWorkflowRun, insertWorkflowRun, startStep } from '../src/crew-flows/run-records.ts';
import {
  recordStepRefusal,
  settleStepResult,
  UNREPORTED,
  workflowStepResults,
} from '../src/crew-flows/step-results.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { postCard, REVIEW_NO_CARD, type ActionRun } from '../src/spark-mcp/actions/confirm.ts';
import type { SparkScope } from '../src/spark-mcp/deps.ts';
import { clearRead } from '../src/spark-mcp/tools/read-gate.ts';
import { reviewStepCopies } from '../src/chat-files/research-copies.ts';
import { UNATTENDED_NEVER_WAITS } from '../src/workflow/card-waits.ts';
import { prepareAskRun } from '../src/workflow/do-run.ts';
import { commandRequest, recordingAppend } from './approval-support.ts';
import { step } from './crew-workflow-support.ts';
import { recordedHooks, toolDeps, type RecordedHooks } from './spark-mcp-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
let recorded: RecordedHooks;

beforeEach(async () => {
  t = await createTestDb();
  recorded = recordedHooks();
});

afterEach(async () => {
  recorded.stop();
  await t.cleanup();
});

interface ReviewStep {
  conversationId: string;
  runId: string;
  workflowRunId: string;
}

async function reviewStep(kind: 'review' | 'run' = 'review'): Promise<ReviewStep> {
  const chat = await startChat(t, 'Review acme/widgets#1');
  await t.db.query(`UPDATE runs SET provider = 'claude', agent_mode = 'default' WHERE id = $1`, [
    chat.runId,
  ]);
  const workflowRunId = randomUUID();
  const sparkId = randomUUID();
  await insertWorkflowRun(t.db, {
    id: workflowRunId,
    workspaceId: t.workspaceId,
    workflow: {
      id: 'deep-review',
      name: 'Deep review',
      steps: [step('look', sparkId), step('write', sparkId, { dependsOn: ['look'] })],
    },
    kind,
    source: kind === 'review' ? 'github_page' : 'mention',
    conversationId: chat.conversationId,
    runId: null,
    message: 'Review acme/widgets#1',
    continues: false,
  });
  await startStep(t.db, workflowRunId, 'look', chat.runId);
  return { ...chat, workflowRunId };
}

function actionRun(at: ReviewStep, review: boolean, unattended = false): ActionRun {
  const scope: SparkScope = {
    workspaceId: t.workspaceId,
    conversationId: at.conversationId,
    runId: at.runId,
    ...(review ? { reviewRun: true } : {}),
    ...(unattended ? { unattended: true } : {}),
    actions: recorded.hooks,
  };
  return { runId: at.runId, hooks: recorded.hooks, scope };
}

const useApp: MacUseAppAction = {
  action: 'mac_use_app',
  app: 'Calculator',
  bundleId: 'com.apple.calculator',
  first: 'Read the display',
};

const plan = { path: 'confirm' as const, requested: false, observed: [] };

async function sparkCards(runId: string) {
  const { rows } = await t.db.query<{ status: string }>(
    `SELECT status FROM approvals WHERE run_id = $1 AND kind = 'spark_action'`,
    [runId],
  );
  return rows.map((row) => row.status);
}

describe('the step result columns', () => {
  it('apply with empty lists and refuse an outcome outside done, partial and blocked', async () => {
    const at = await reviewStep();
    const [look] = await workflowStepResults(t.db, at.workflowRunId);
    expect(look).toMatchObject({ outcome: null, notChecked: [], refused: [] });
    await expect(
      t.db.query(`UPDATE workflow_run_steps SET outcome = 'fine' WHERE workflow_run_id = $1`, [
        at.workflowRunId,
      ]),
    ).rejects.toThrow(/check constraint/);
  });
});

describe('a card in a review step', () => {
  it('is never created: Spark records a refusal for the step and tells the agent why', async () => {
    const at = await reviewStep();
    const refused = postCard(t.db, actionRun(at, true), useApp, plan);
    await expect(refused).rejects.toThrow(REVIEW_NO_CARD);
    await expect(refused).rejects.toThrow('mac_use_app');
    expect(await sparkCards(at.runId)).toEqual([]);
    const [look] = await workflowStepResults(t.db, at.workflowRunId);
    expect(look!.refused).toEqual([
      { what: 'mac_use_app: Let the agent use Calculator in this chat?', reason: REVIEW_NO_CARD },
    ]);
    expect(recorded.audited).toContainEqual(
      expect.objectContaining({
        method: 'spark/mac_use_app',
        params: expect.objectContaining({ outcome: 'refused', review: true }),
      }),
    );
  });

  it('is still shown, waiting for the user, outside a review', async () => {
    const at = await reviewStep('run');
    const card = await postCard(t.db, actionRun(at, false), useApp, plan);
    expect(card.status).toBe('pending');
    expect(await sparkCards(at.runId)).toEqual(['pending']);
    const [look] = await workflowStepResults(t.db, at.workflowRunId);
    expect(look!.refused).toEqual([]);
  });

  it('is never created in a run started by a schedule or a trigger, but a card the mode allows still runs', async () => {
    const at = await reviewStep('run');
    const refused = postCard(t.db, actionRun(at, false, true), useApp, plan);
    await expect(refused).rejects.toThrow(UNATTENDED_NEVER_WAITS);
    expect(await sparkCards(at.runId)).toEqual([]);
    const [look] = await workflowStepResults(t.db, at.workflowRunId);
    expect(look!.refused).toEqual([
      {
        what: 'mac_use_app: Let the agent use Calculator in this chat?',
        reason: UNATTENDED_NEVER_WAITS,
      },
    ]);
    const allowed = { ...plan, path: 'perform' as const };
    const card = await postCard(t.db, actionRun(at, false, true), useApp, allowed);
    expect(card.status).toBe('allowed');
  });

  it('lets a read of connected work data run at once with no card, while Manual asks elsewhere', async () => {
    const read: AtlassianReadAction = {
      action: 'atlassian_read',
      product: 'jira',
      what: 'Read ACME-1',
    };
    const at = await reviewStep();
    const context = { deps: toolDeps(t), scope: actionRun(at, true).scope };
    expect(await clearRead(context, read, 'Jira')).toEqual({ cleared: true, decision: 'mode' });
    expect(await sparkCards(at.runId)).toEqual([]);
    const [look] = await workflowStepResults(t.db, at.workflowRunId);
    expect(look!.refused).toEqual([]);
  });
});

describe('the shell gate in a review step', () => {
  it('records each command it refuses as the step’s refusal', async () => {
    const at = await reviewStep();
    const root = await realpath(await mkdtemp(join(tmpdir(), 'spark-review-gate-')));
    try {
      const gate = prepareAskRun(
        {
          db: t.db,
          runStore: pgRunStore(t.db),
          runId: at.runId,
          provider: 'claude',
          mode: 'default',
          append: recordingAppend().append,
          onTimeout: () => undefined,
        },
        { identity: { threadId: at.conversationId }, workflowStep: true, reviewRun: true },
      );
      const answer = await gate.review(
        commandRequest(root, 'rm -rf build'),
        new AbortController().signal,
      );
      expect(answer.outcome).toBe('selected');
      const [look] = await workflowStepResults(t.db, at.workflowRunId);
      expect(look!.refused).toHaveLength(1);
      expect(look!.refused[0]!.what).toContain('rm -rf build');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('a review step’s copy of another repository', () => {
  it('reads inside the copy at once but refuses a symlink that leads out of it', async () => {
    const at = await reviewStep();
    const base = await realpath(await mkdtemp(join(tmpdir(), 'spark-review-copy-')));
    try {
      const root = join(base, 'project');
      const outside = join(base, 'outside');
      const copy = join(reviewStepCopies(join(base, 'research')), at.runId, 'repo');
      await Promise.all([mkdir(root), mkdir(outside), mkdir(copy, { recursive: true })]);
      await writeFile(join(copy, 'a.ts'), 'x');
      await writeFile(join(outside, 'secret.txt'), 'x');
      await symlink(outside, join(copy, 'link'));
      const gate = prepareAskRun(
        {
          db: t.db,
          runStore: pgRunStore(t.db),
          runId: at.runId,
          provider: 'claude',
          mode: 'default',
          append: recordingAppend().append,
          onTimeout: () => undefined,
          researchCopies: join(base, 'research'),
        },
        { identity: { threadId: at.conversationId }, workflowStep: true, reviewRun: true },
      );
      const review = (command: string) =>
        gate.review(commandRequest(root, command), new AbortController().signal);
      const allowed = await review(`cat ${join(copy, 'a.ts')}`);
      expect(allowed).toMatchObject({ outcome: 'selected', optionId: 'allow' });
      const viaGrep = await review(`grep -rn needle ${join(copy, 'link')}`);
      expect(viaGrep).toMatchObject({ outcome: 'selected', optionId: 'reject' });
      const viaCat = await review(`cat ${join(copy, 'link', 'secret.txt')}`);
      expect(viaCat).toMatchObject({ outcome: 'selected', optionId: 'reject' });
      const [look] = await workflowStepResults(t.db, at.workflowRunId);
      expect(look!.refused).toHaveLength(2);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  it('records a permission request the agent’s session declined through the same gate', async () => {
    const at = await reviewStep();
    const gate = prepareAskRun(
      {
        db: t.db,
        runStore: pgRunStore(t.db),
        runId: at.runId,
        provider: 'claude',
        mode: 'default',
        append: recordingAppend().append,
        onTimeout: () => undefined,
      },
      { identity: { threadId: at.conversationId }, workflowStep: true, reviewRun: true },
    );
    await gate.refused?.('Edit a.ts', 'a review only reads');
    const [look] = await workflowStepResults(t.db, at.workflowRunId);
    expect(look!.refused).toEqual([{ what: 'Edit a.ts', reason: 'a review only reads' }]);
  });
});

describe('settling a review step', () => {
  it('keeps the reported outcome and what was not checked, and a refusal alone leaves done as it is', async () => {
    const at = await reviewStep();
    await settleStepResult(
      t.db,
      at.workflowRunId,
      'look',
      'Fine.\nResult: done\nNot checked: the migration; the docs',
    );
    let [look] = await workflowStepResults(t.db, at.workflowRunId);
    expect(look).toMatchObject({ outcome: 'partial', notChecked: ['the migration', 'the docs'] });

    await settleStepResult(
      t.db,
      at.workflowRunId,
      'look',
      'Fine.\nResult: done\nNot checked: none',
    );
    [look] = await workflowStepResults(t.db, at.workflowRunId);
    expect(look).toMatchObject({ outcome: 'done', notChecked: [] });

    await recordStepRefusal(t.db, at.runId, { what: 'github_read', reason: 'no sign-in' });
    await settleStepResult(t.db, at.workflowRunId, 'look', 'Fine.\nResult: done');
    [look] = await workflowStepResults(t.db, at.workflowRunId);
    expect(look).toMatchObject({ outcome: 'done', notChecked: [] });
    expect(look!.refused).toHaveLength(1);

    await settleStepResult(t.db, at.workflowRunId, 'look', 'Result: blocked');
    [look] = await workflowStepResults(t.db, at.workflowRunId);
    expect(look!.outcome).toBe('blocked');

    await settleStepResult(t.db, at.workflowRunId, 'look', 'No result line.');
    [look] = await workflowStepResults(t.db, at.workflowRunId);
    expect(look!.outcome).toBe('partial');
  });

  it('records a step that never reported its result as partial, never done', async () => {
    const at = await reviewStep();
    await settleStepResult(t.db, at.workflowRunId, 'look', 'Looks fine to me.');
    const [look] = await workflowStepResults(t.db, at.workflowRunId);
    expect(look).toMatchObject({ outcome: 'partial', notChecked: [UNREPORTED], refused: [] });
  });

  it('shows the results on the workflow run the web app reads', async () => {
    const at = await reviewStep();
    await recordStepRefusal(t.db, at.runId, { what: 'mac_use_app', reason: 'no card' });
    await settleStepResult(t.db, at.workflowRunId, 'look', 'Result: partial\nNot checked: CI');
    const run = await getWorkflowRun(t.db, t.workspaceId, at.workflowRunId);
    expect(run!.steps[0]).toMatchObject({
      stepId: 'look',
      outcome: 'partial',
      notChecked: ['CI'],
      refused: [{ what: 'mac_use_app', reason: 'no card' }],
    });
    expect(run!.steps[1]).toMatchObject({ outcome: null, notChecked: [], refused: [] });
  });
});
