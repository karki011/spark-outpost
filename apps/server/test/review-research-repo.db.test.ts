import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  researchCopyFolder,
  removeReviewStepCopies,
  reviewStepCopies,
  sweepReviewStepCopies,
} from '../src/chat-files/research-copies.ts';
import { insertWorkflowRun, startStep } from '../src/crew-flows/run-records.ts';
import { workflowStepResults } from '../src/crew-flows/step-results.ts';
import { saveGitHubToken } from '../src/persistence/github-tokens.ts';
import { memorySecretStore } from '../src/setup/secrets.ts';
import { step } from './crew-workflow-support.ts';
import {
  exists,
  gitHubWorld,
  removeWorld,
  testCloneJobs,
  type GitHubWorld,
} from './github-repo-support.ts';
import {
  recordedHooks,
  startSparkTools,
  type RecordedHooks,
  type SparkToolsHarness,
} from './spark-mcp-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let world: GitHubWorld;
let t: TestDb;
let recorded: RecordedHooks;
let tools: SparkToolsHarness | null = null;
let chat: { conversationId: string; runId: string };
let workflowRunId: string;

interface Copied {
  repo: string;
  path: string;
  reused: boolean;
  note: string;
}

beforeAll(async () => {
  world = await gitHubWorld();
});

afterAll(async () => {
  await removeWorld(world);
});

beforeEach(async () => {
  t = await createTestDb();
  recorded = recordedHooks();
  chat = await startChat(t, 'Review acme/widgets#1');
  await t.db.query(
    `UPDATE runs SET provider = 'claude', agent_mode = 'default', used_mode = 'default',
       mode = 'ask' WHERE id = $1`,
    [chat.runId],
  );
  workflowRunId = randomUUID();
  await insertWorkflowRun(t.db, {
    id: workflowRunId,
    workspaceId: t.workspaceId,
    workflow: { id: 'reviewer', name: 'Reviewer', steps: [step('pip', randomUUID())] },
    kind: 'review',
    source: 'github_page',
    conversationId: chat.conversationId,
    runId: null,
    message: 'Review acme/widgets#1',
    continues: false,
  });
  await startStep(t.db, workflowRunId, 'pip', chat.runId);
  await saveGitHubToken(t.db, t.workspaceId, {
    host: 'github.com',
    login: 'octo',
    scopes: ['repo'],
    expiresAt: null,
    repos: [],
  });
});

afterEach(async () => {
  recorded.stop();
  await tools?.close();
  tools = null;
  await t.cleanup();
});

const gitHubApi: typeof fetch = async (input) => {
  const url = input instanceof Request ? input.url : String(input);
  if (new URL(url).pathname === '/repos/acme/widgets') {
    return Response.json({ full_name: 'acme/widgets' });
  }
  return Response.json({ message: 'Not Found' }, { status: 404 });
};

async function open(): Promise<void> {
  tools = await startSparkTools(
    t,
    {
      conversationId: chat.conversationId,
      runId: chat.runId,
      reviewRun: true,
      actions: recorded.hooks,
    },
    {
      clones: () => testCloneJobs(t, world),
      researchCopies: world.research,
      secrets: memorySecretStore({ github: 'ghp_test' }),
      fetch: gitHubApi,
    },
  );
}

const copy = (repo: string) => tools!.call('spark_research_repo', { repo });

async function cards(): Promise<number> {
  const { rows } = await t.db.query(`SELECT 1 FROM approvals WHERE run_id = $1`, [chat.runId]);
  return rows.length;
}

describe('spark_research_repo in a review step', () => {
  it('copies a repo GitHub can reach at once, with no card, into the step’s own folder', async () => {
    await open();
    const copied = (await copy('acme/widgets')).json<Copied>();
    const stepCopies = reviewStepCopies(world.research);
    expect(copied.path).toBe(researchCopyFolder(stepCopies, chat.runId, 'acme/widgets'));
    expect(copied.note).toContain('deleted when this review step ends');
    expect(await exists(path.join(copied.path, 'README.md'))).toBe(true);
    expect(await cards()).toBe(0);
    expect((await workflowStepResults(t.db, workflowRunId))[0]!.refused).toEqual([]);

    expect(await sweepReviewStepCopies(t.db, world.research)).toBe(0);
    expect(await exists(copied.path)).toBe(true);
    await t.db.query(`UPDATE runs SET status = 'succeeded' WHERE id = $1`, [chat.runId]);
    expect(await sweepReviewStepCopies(t.db, world.research)).toBe(1);
    expect(await exists(copied.path)).toBe(false);
  });

  it('deletes the step’s copies when the step settles', async () => {
    await open();
    const copied = (await copy('acme/widgets')).json<Copied>();
    await removeReviewStepCopies(world.research, chat.runId);
    expect(await exists(copied.path)).toBe(false);
    expect(
      await exists(researchCopyFolder(world.research, chat.conversationId, 'acme/widgets')),
    ).toBe(false);
  });

  it('refuses a repo the GitHub sign-in can’t reach, with no card, and records it for the step', async () => {
    await open();
    const refused = await copy('acme/secret');
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('your GitHub sign-in can’t reach it');
    expect(await cards()).toBe(0);
    const [pip] = await workflowStepResults(t.db, workflowRunId);
    expect(pip!.refused).toEqual([
      {
        what: 'github_read: Let the agent copy acme/secret to read it?',
        reason: 'your GitHub sign-in can’t reach it',
      },
    ]);
  });

  it('refuses in a step with no folder, since it could not read the copy', async () => {
    await t.db.query(`UPDATE runs SET mode = 'chat' WHERE id = $1`, [chat.runId]);
    await open();
    const refused = await copy('acme/widgets');
    expect(refused.text).toContain('no folder and no file tools');
    const folder = researchCopyFolder(reviewStepCopies(world.research), chat.runId, 'acme/widgets');
    expect(await exists(folder)).toBe(false);
  });

  it('sweeps step folders whose run is gone', async () => {
    const orphan = researchCopyFolder(
      reviewStepCopies(world.research),
      randomUUID(),
      'acme/widgets',
    );
    await mkdir(orphan, { recursive: true });
    expect(await sweepReviewStepCopies(t.db, world.research)).toBe(1);
    expect(await exists(orphan)).toBe(false);
  });
});
