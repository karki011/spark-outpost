import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLACE_STEPS, workflowTriggersSchema } from '@spark-outpost/contracts';
import { listWorkflowRuns } from '../src/crew-flows/run-records.ts';
import { saveTriggers } from '../src/crew-flows/trigger-records.ts';
import { getConversationDetail } from '../src/persistence/conversations.ts';
import { dependencyJobs, markUnfinishedDependencies } from '../src/projects/dependency-jobs.ts';
import type { DepsPrep } from '../src/projects/worktree-deps.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { newSpark, saveFlow, step, useWorkflowsDir } from './crew-workflow-support.ts';
import { chatOnItsBranch, shipAccessTo, type BranchChat } from './publish-step-support.ts';
import { git, startGitHubStub, write, type GitHubStub } from './ship-support.ts';
import { createTestDb, type TestDb } from './support.ts';
import { driveToEnd, sendMessage } from './turn-support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

const FLOW = 'review';
const SOON = { timeout: 20_000 };
const prepared: DepsPrep = {
  method: 'offline_install',
  durationMs: 1,
  note: null,
  folders: 0,
  lockfileMatched: true,
  stale: false,
};

let t: TestDb;
let base: string;
let stub: GitHubStub;
let worker: Worker;
let chats = 0;
let dropWorkflows: () => Promise<void>;
let mains: string[];
let release: (prep: DepsPrep) => void;

const prepare = (main: string) =>
  new Promise<DepsPrep | null>((resolve) => {
    mains.push(main);
    release = resolve;
  });

beforeAll(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-deps-steps-')));
  process.env.FAKE_GH_NODE = process.execPath;
  process.env.FAKE_GH_STATE = path.join(base, 'gh-state');
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

beforeEach(async () => {
  t = await createTestDb();
  stub = await startGitHubStub();
  process.env.FAKE_GH_API = stub.url;
  await writeFile(path.join(base, 'gh-state'), 'octo-cli');
  await connectAgents(t);
  dropWorkflows = await useWorkflowsDir();
  const spark = await newSpark(t, 'Pip');
  await saveFlow(t, FLOW, [step('review', spark.id, { prompt: 'Review the change.' })]);
  mains = [];
  chats += 1;
  worker = startTurnWorker(t, {
    shipAccess: shipAccessTo(stub.url),
    sessions: path.join(base, `sessions-${chats}`),
    dependencies: dependencyJobs({ prepare }),
  });
});

afterEach(async () => {
  release(prepared);
  await worker.stop();
  await stub.close();
  await t.cleanup();
  await dropWorkflows();
});

async function chatStillPreparing(): Promise<BranchChat> {
  const chat = await chatOnItsBranch(t, base, `steps-${chats}`, 'full-auto');
  const { root } = chat.repo;
  await write(root, 'package.json', '{"name":"app","packageManager":"pnpm@10.0.0"}');
  await write(root, '.gitignore', 'node_modules\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'app');
  await t.db.query('UPDATE chat_worktrees SET repo_root = $2 WHERE conversation_id = $1', [
    chat.conversationId,
    path.join(base, 'checkout'),
  ]);
  await markUnfinishedDependencies(root);
  return chat;
}

async function stepWaits({ conversationId }: BranchChat, runId: string) {
  await vi.waitFor(async () => {
    const detail = await getConversationDetail(t.db, conversationId);
    expect(detail!.activity[runId]).toContainEqual(
      expect.objectContaining({ name: PLACE_STEPS.dependencies, done: false }),
    );
    expect(mains).toHaveLength(1);
  }, SOON);
  const { rows } = await t.db.query('SELECT id FROM runs WHERE parent_run_id = $1', [runId]);
  expect(rows).toEqual([]);
}

async function finishes({ conversationId }: BranchChat, runId: string) {
  release(prepared);
  expect((await driveToEnd(t, conversationId, runId)).run.status).toBe('succeeded');
  const [run] = await listWorkflowRuns(t.db, t.workspaceId, FLOW);
  expect(run).toMatchObject({ status: 'succeeded' });
  expect(mains).toEqual([path.join(base, 'checkout')]);
}

describe('a workflow’s steps while dependencies are being prepared', { timeout: 120_000 }, () => {
  it.each(['do', 'ask'] as const)(
    'wait when a message in %s mode names a workflow that only reads',
    async (permission) => {
      const chat = await chatStillPreparing();
      const text = `@${FLOW} look at the change`;
      const runId = await sendMessage(t, chat.conversationId, text, { permission });
      await stepWaits(chat, runId);
      await finishes(chat, runId);
    },
  );

  it('wait when the workflow reviews the branch before it is published', async () => {
    await saveTriggers(
      t.db,
      t.workspaceId,
      FLOW,
      workflowTriggersSchema.parse({ beforePublish: true }),
    );
    const chat = await chatStillPreparing();
    const runId = await sendMessage(t, chat.conversationId, 'Fix the divider. #build', {
      permission: 'do',
      level: 'full-auto',
    });
    await stepWaits(chat, runId);
    await finishes(chat, runId);
  });
});
