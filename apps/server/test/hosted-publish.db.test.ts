import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HOSTED_GIT_SECRET } from '../src/hosted/claude-account.ts';
import { createHostedCheckout, prepareLayout } from '../src/hosted/checkout/create.ts';
import { checkoutLayoutUnder, treeOf, useHostedCheckouts } from '../src/hosted/checkout/layout.ts';
import {
  NO_CHANGES_LINE,
  NO_TOKEN_LINE,
  STOPPED_LINE,
  hostedPublishStep,
  type PublishSeams,
} from '../src/hosted/publish/publish-step.ts';
import { PushRefusedError } from '../src/hosted/publish/push.ts';
import type { CloneRepository } from '../src/hosted/repo-projects.ts';
import { insertChatWorktree } from '../src/persistence/chat-worktrees.ts';
import { snapshotRun } from '../src/projects/run-changes.ts';
import { memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import type { ChatTurnContext } from '../src/workflow/chat-turn-hooks.ts';
import type { TurnResult } from '../src/workflow/agent-turn.ts';
import { fakeIssuer, type FakeIssuer } from './fake-oidc-issuer.ts';
import { createHostedApp, hostedRequest, signIn, type HostedApp } from './hosted-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const run = promisify(execFile);
const REPO = {
  id: 'git.example.com/team/app',
  name: 'team/app',
  url: 'https://git.example.com/team/app.git',
};
const TASK = 'Rename the settings page';
const TOKEN = 'test-token-not-real-3f9a';
const GIT_ENV = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };

let t: TestDb;
let issuer: FakeIssuer;
let app: HostedApp;
let base: string;
let secrets: SecretStore;
let pushes: { commit: string; branch: string; token: string }[];
let remote: string;

async function git(cwd: string, ...args: string[]) {
  return (await run('git', ['-C', cwd, ...args], { env: GIT_ENV })).stdout.trim();
}

const fakeClone: CloneRepository = async (_repository, destination) => {
  await mkdir(destination, { recursive: true });
  await git(destination, 'init', '-q', '-b', 'main');
  await writeFile(join(destination, 'README.md'), 'hello\n');
  await writeFile(join(destination, 'settings.ts'), 'export const page = "settings";\n');
  await git(destination, 'add', '.');
  await git(destination, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  await git(destination, 'branch', 'release');
};

const seams: PublishSeams = {
  push: async (place, _repository, token, commit, branch) => {
    pushes.push({ commit, branch, token });
    await run(
      'git',
      [`--git-dir=${place.gitDir}`, 'push', '-q', remote, `${commit}:refs/heads/${branch}`],
      {
        env: GIT_ENV,
      },
    );
  },
};

type GitHubCall = { method: string; path: string; body: unknown; auth: string | null };
let calls: GitHubCall[];
let openPulls: { number: number; html_url: string }[];

const gitHub: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const method = init?.method ?? 'GET';
  const auth = new Headers(init?.headers).get('authorization');
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  calls.push({ method, path: `${url.pathname}${url.search}`, body, auth });
  expect(init?.redirect).toBe('error');
  if (url.pathname === '/api/v3/meta') return Response.json({ installed_version: '3.15.0' });
  if (method === 'GET') return Response.json(openPulls);
  const pull = { number: 7, html_url: 'https://git.example.com/team/app/pull/7' };
  openPulls.push(pull);
  return Response.json(pull, { status: 201 });
};

beforeEach(async () => {
  t = await createTestDb();
  issuer = fakeIssuer();
  base = await realpath(await mkdtemp(join(tmpdir(), 'spark-hosted-publish-')));
  remote = join(base, 'remote.git');
  await run('git', ['init', '-q', '--bare', remote]);
  secrets = memorySecretStore();
  await secrets.set(HOSTED_GIT_SECRET, TOKEN);
  pushes = [];
  calls = [];
  openPulls = [];
  app = createHostedApp(t, issuer, {
    hostedRuns: {
      settings: { agent: null, workDir: null, repositories: [REPO], testAgent: true },
      cloneRoot: join(base, 'repos'),
      cloneRepository: fakeClone,
    },
  });
});

afterEach(async () => {
  useHostedCheckouts(null);
  await t.cleanup();
  await rm(base, { recursive: true, force: true });
});

interface Started {
  id: string;
  runId: string;
  tree: string;
  cookie: string;
  branch: string;
}

function branchOf(id: string): string {
  return `spark/rename-the-settings-page-${id.slice(0, 8)}`;
}

async function startRun(publish: 'pull_request' | 'keep' = 'pull_request'): Promise<Started> {
  const { cookie } = await signIn(app, issuer);
  const id = randomUUID();
  const body = { id, messageId: randomUUID(), task: TASK, repositoryId: REPO.id, publish };
  await hostedRequest(app, 'post', '/api/spark-run/new-run', cookie).send(body).expect(201);
  return checkedOut(id, cookie, 'main');
}

async function checkedOut(id: string, cookie: string, baseBranch: string): Promise<Started> {
  const { rows } = await t.db.query<{ run_id: string; project_id: string; root_path: string }>(
    `SELECT r.id AS run_id, p.id AS project_id, p.root_path FROM runs r
     JOIN conversation_projects cp ON cp.conversation_id = r.conversation_id
     JOIN projects p ON p.id = cp.project_id WHERE r.conversation_id = $1`,
    [id],
  );
  const { run_id: runId, project_id: projectId, root_path: clone } = rows[0]!;
  const layout = checkoutLayoutUnder(join(base, 'work'));
  await prepareLayout(layout);
  useHostedCheckouts(layout);
  const worktreeId = randomUUID();
  const tree = treeOf(layout, worktreeId);
  const branch = branchOf(id);
  await createHostedCheckout(layout, clone, tree, { kind: 'new', branch, from: baseBranch });
  await insertChatWorktree(t.db, {
    id: worktreeId,
    conversationId: id,
    projectId,
    repoRoot: clone,
    path: tree,
    branch,
    baseBranch,
    baseCommit: await git(clone, 'rev-parse', baseBranch),
    landedCommit: null,
    inPlace: false,
    ownsBranch: true,
  });
  await snapshotRun(t.db, runId, tree);
  return { id, runId, tree, cookie, branch };
}

function turnOf(started: Started, signal = new AbortController().signal): ChatTurnContext {
  return {
    deps: {
      db: t.db,
      branchPrefix: 'spark',
      shipAccess: {
        secrets,
        fetch: gitHub,
        runCommand: async () => ({}) as never,
        locateGh: async () => null,
      },
    },
    lease: { runId: started.runId },
    input: {
      workspaceId: t.workspaceId,
      projectRoots: [started.tree],
      identity: { threadId: started.id },
      userRequest: TASK,
    },
    control: { signal },
  } as unknown as ChatTurnContext;
}

const REPLY: TurnResult = { outcome: 'succeeded', error: null, text: 'Done.', messageId: null };

async function publishes(id: string) {
  const { rows } = await t.db.query<{ status: string; line: string; pull_number: number | null }>(
    `SELECT status, line, pull_number FROM hosted_publishes WHERE conversation_id = $1 ORDER BY created_at`,
    [id],
  );
  return rows;
}

async function auditOf(id: string) {
  const { rows } = await t.db.query<{ payload: Record<string, unknown> }>(
    `SELECT l.payload FROM run_protocol_log l JOIN runs r ON r.id = l.run_id
     WHERE r.conversation_id = $1 AND l.method = 'spark/hosted_run' ORDER BY l.seq`,
    [id],
  );
  return rows.map((row) => row.payload);
}

async function renameAndDelete(tree: string) {
  await run('mv', [join(tree, 'settings.ts'), join(tree, 'preferences.ts')]);
  await rm(join(tree, 'README.md'));
  await writeFile(join(tree, 'NOTES.md'), 'notes\n');
}

describe('publishing a hosted run', () => {
  it('commits as the starter, pushes the run’s own branch and opens a pull request', async () => {
    const started = await startRun();
    await renameAndDelete(started.tree);
    await hostedPublishStep(turnOf(started), REPLY, seams);
    expect(pushes).toEqual([{ commit: expect.any(String), branch: started.branch, token: TOKEN }]);
    const commit = pushes[0]!.commit;
    expect(await git(remote, 'rev-parse', started.branch)).toBe(commit);
    expect(await git(remote, 'log', '-1', '--format=%an <%ae>|%cn', commit)).toBe(
      'Test Member <member@example.com>|Spark Outpost',
    );
    expect((await git(remote, 'ls-tree', '--name-only', commit)).split('\n')).toEqual([
      'NOTES.md',
      'preferences.ts',
    ]);
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'GET /api/v3/meta',
      `GET /api/v3/repos/team/app/pulls?state=open&head=team%3A${encodeURIComponent(started.branch)}`,
      'POST /api/v3/repos/team/app/pulls',
    ]);
    expect(calls[2]!.body).toMatchObject({ head: started.branch, base: 'main', title: TASK });
    expect(calls.every((call) => call.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(await publishes(started.id)).toEqual([
      expect.objectContaining({ status: 'published', pull_number: 7 }),
    ]);
    const view = await hostedRequest(
      app,
      'get',
      `/api/spark-run/chats/${started.id}/view`,
      started.cookie,
    ).expect(200);
    expect(view.body.publish).toBe('pull_request');
    expect(view.body.entries.at(-1)).toMatchObject({
      kind: 'publish',
      result: {
        outcome: 'published',
        branch: started.branch,
        pull: { number: 7, url: 'https://git.example.com/team/app/pull/7' },
      },
    });
    const audit = await auditOf(started.id);
    const published = audit.find((entry) => entry.action === 'hosted_publish');
    expect(published).toMatchObject({
      outcome: 'published',
      branch: started.branch,
      commit,
      pullRequest: 7,
    });
    const text = JSON.stringify(audit);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain('preferences.ts');
    const rows = await hostedRequest(app, 'get', '/api/spark-run/runs', started.cookie).expect(200);
    expect(JSON.stringify(rows.body)).toContain('"number":7');
  });

  it('opens an agent token’s pull request against its base branch and reports the link', async () => {
    const { cookie } = await signIn(app, issuer);
    const made = await hostedRequest(app, 'post', '/api/hosted/agent-tokens', cookie)
      .send({
        name: 'Bot',
        repositories: [REPO.id],
        scopes: ['run:create', 'run:read'],
        pullRequests: true,
        days: 7,
      })
      .expect(201);
    const agent = (method: 'get' | 'post', path: string) =>
      hostedRequest(app, method, path).set('Authorization', `Bearer ${made.body.secret}`);
    const begun = await agent('post', '/api/agent/runs')
      .send({ repo: REPO.id, task: TASK, publish: 'pr', baseBranch: 'release' })
      .expect(201);
    const id = begun.body.runId as string;
    const chat = await t.db.query(`SELECT work_branch FROM conversations WHERE id = $1`, [id]);
    expect(chat.rows[0]).toEqual({ work_branch: 'release' });
    const started = await checkedOut(id, cookie, 'release');
    await renameAndDelete(started.tree);
    await hostedPublishStep(turnOf(started), REPLY, seams);
    expect(calls.at(-1)!.body).toMatchObject({ head: started.branch, base: 'release' });
    const read = await agent('get', `/api/agent/runs/${id}`).expect(200);
    expect(read.body).toMatchObject({
      branch: started.branch,
      prUrl: 'https://git.example.com/team/app/pull/7',
      prState: 'open',
      publish: 'pull_request',
    });
  });

  it('pushes a second turn to the same branch and updates the same pull request', async () => {
    const started = await startRun();
    await renameAndDelete(started.tree);
    await hostedPublishStep(turnOf(started), REPLY, seams);
    await hostedRequest(app, 'post', `/api/spark-run/chats/${started.id}/messages`, started.cookie)
      .send({ messageId: randomUUID(), text: 'And the notes' })
      .expect(201);
    const { rows } = await t.db.query<{ id: string }>(
      `SELECT id FROM runs WHERE conversation_id = $1 AND id <> $2`,
      [started.id, started.runId],
    );
    const second = { ...started, runId: rows[0]!.id };
    await snapshotRun(t.db, second.runId, started.tree);
    await writeFile(join(started.tree, 'NOTES.md'), 'more notes\n');
    await hostedPublishStep(turnOf(second), REPLY, seams);
    expect(pushes.map((push) => push.branch)).toEqual([started.branch, started.branch]);
    expect(await git(remote, 'rev-parse', `${started.branch}~1`)).toBe(pushes[0]!.commit);
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    expect((await publishes(started.id)).map((row) => row.line)).toEqual([
      expect.stringContaining('opened pull request #7'),
      expect.stringContaining('updated pull request #7'),
    ]);
  });

  it('publishes nothing for a turn with no changes or a run set to keep its changes', async () => {
    const started = await startRun();
    await hostedPublishStep(turnOf(started), REPLY, seams);
    expect(await publishes(started.id)).toEqual([
      expect.objectContaining({ status: 'not_published', line: NO_CHANGES_LINE }),
    ]);
    const kept = await startRun('keep');
    await renameAndDelete(kept.tree);
    await hostedPublishStep(turnOf(kept), REPLY, seams);
    expect(await publishes(kept.id)).toEqual([]);
    expect(pushes).toEqual([]);
  });

  it('publishes once when the step is asked twice for the same turn', async () => {
    const started = await startRun();
    await renameAndDelete(started.tree);
    await Promise.all([
      hostedPublishStep(turnOf(started), REPLY, seams),
      hostedPublishStep(turnOf(started), REPLY, seams),
    ]);
    expect(pushes).toHaveLength(1);
    expect(await publishes(started.id)).toHaveLength(1);
  });

  it('leaves the turn succeeded with one line when the push is refused', async () => {
    const started = await startRun();
    await renameAndDelete(started.tree);
    const refusing: PublishSeams = {
      push: async () => {
        throw new PushRefusedError('Not published: git.example.com refused the push.');
      },
    };
    const reply = await hostedPublishStep(turnOf(started), REPLY, refusing);
    expect(reply).toEqual(REPLY);
    expect(await publishes(started.id)).toEqual([
      expect.objectContaining({
        status: 'not_published',
        line: 'Not published: git.example.com refused the push.',
      }),
    ]);
    expect(calls).toEqual([]);
  });

  it('tries an unfinished publication again on a turn that changes nothing', async () => {
    const started = await startRun();
    await renameAndDelete(started.tree);
    const refusing: PublishSeams = {
      push: async () => {
        throw new PushRefusedError('Not published: git.example.com refused the push.');
      },
    };
    await hostedPublishStep(turnOf(started), REPLY, refusing);
    await hostedRequest(app, 'post', `/api/spark-run/chats/${started.id}/messages`, started.cookie)
      .send({ messageId: randomUUID(), text: 'Try publishing again' })
      .expect(201);
    const { rows } = await t.db.query<{ id: string }>(
      `SELECT id FROM runs WHERE conversation_id = $1 AND id <> $2`,
      [started.id, started.runId],
    );
    const second = { ...started, runId: rows[0]!.id };
    await snapshotRun(t.db, second.runId, started.tree);
    await hostedPublishStep(turnOf(second), REPLY, seams);
    expect(pushes.map((push) => push.branch)).toEqual([started.branch]);
    expect((await publishes(started.id)).map((row) => row.status)).toEqual([
      'not_published',
      'published',
    ]);
  });

  it('pushes nothing when the run is stopped while publishing', async () => {
    const started = await startRun();
    await renameAndDelete(started.tree);
    const stop = new AbortController();
    const killed: PublishSeams = {
      push: async () => {
        stop.abort();
        throw new Error('git was stopped');
      },
    };
    await hostedPublishStep(turnOf(started, stop.signal), REPLY, killed);
    expect(pushes).toEqual([]);
    expect(await publishes(started.id)).toEqual([
      expect.objectContaining({ status: 'not_published', line: STOPPED_LINE }),
    ]);
  });

  it('says so when this Spark has no git token or the change holds a secret file', async () => {
    const started = await startRun();
    await renameAndDelete(started.tree);
    await secrets.set(HOSTED_GIT_SECRET, '');
    await hostedPublishStep(turnOf(started), REPLY, seams);
    expect((await publishes(started.id))[0]?.line).toBe(NO_TOKEN_LINE);
    const secret = await startRun();
    await secrets.set(HOSTED_GIT_SECRET, TOKEN);
    await writeFile(join(secret.tree, '.env'), 'API_KEY=x\n');
    await hostedPublishStep(turnOf(secret), REPLY, seams);
    expect((await publishes(secret.id))[0]?.line).toMatch(
      /^Not published: \.env looks like a secret file/,
    );
    expect(pushes).toEqual([]);
  });
});

describe('the publish choice', () => {
  it('lets only the starter or an admin change it, and audits the change', async () => {
    const started = await startRun();
    const other = await signIn(app, issuer, 'other@example.com');
    const admin = await signIn(app, issuer, 'admin@example.com');
    const path = `/api/spark-run/chats/${started.id}/publish`;
    await hostedRequest(app, 'post', path, other.cookie).send({ publish: 'keep' }).expect(403);
    await hostedRequest(app, 'post', path, started.cookie).send({ publish: 'keep' }).expect(200);
    const changed = await hostedRequest(app, 'post', path, admin.cookie)
      .send({ publish: 'pull_request' })
      .expect(200);
    expect(changed.body.publish).toBe('pull_request');
    await hostedRequest(app, 'post', path, started.cookie).send({ publish: 'push' }).expect(400);
    await hostedRequest(app, 'post', path, null).send({ publish: 'keep' }).expect(401);
    const audit = await auditOf(started.id);
    expect(audit.filter((entry) => entry.action === 'hosted_publish_choice')).toEqual([
      expect.objectContaining({
        publish: 'keep',
        by: expect.objectContaining({ email: 'member@example.com' }),
      }),
      expect.objectContaining({
        publish: 'pull_request',
        by: expect.objectContaining({ email: 'admin@example.com' }),
      }),
    ]);
  });
});
