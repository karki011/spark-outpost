import { execFile } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreateAgentTokenRequest } from '@spark-outpost/contracts';
import { sweepCallbacks, type SendCallback } from '../src/hosted/agent-runs/callback-sweep.ts';
import type { CloneRepository } from '../src/hosted/repo-projects.ts';
import { memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { fakeIssuer, type FakeIssuer } from './fake-oidc-issuer.ts';
import {
  PUBLIC_HOST,
  createHostedApp,
  hostedRequest,
  signIn,
  type HostedApp,
} from './hosted-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const run = promisify(execFile);
const REPO = {
  id: 'git.example.com/team/app',
  name: 'team/app',
  url: 'https://git.example.com/team/app.git',
};
const OTHER = {
  id: 'git.example.com/team/other',
  name: 'team/other',
  url: 'https://git.example.com/team/other.git',
};

let t: TestDb;
let issuer: FakeIssuer;
let app: HostedApp;
let cloneRoot: string;
let secrets: SecretStore;

const fakeClone: CloneRepository = async (_repository, destination) => {
  await mkdir(destination, { recursive: true });
  const git = (...args: string[]) =>
    run('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
      cwd: destination,
    });
  await git('init', '-q', '-b', 'main');
  await git('commit', '-q', '--allow-empty', '-m', 'first');
  await git('branch', 'release');
  await git('tag', 'release');
};

beforeEach(async () => {
  t = await createTestDb();
  issuer = fakeIssuer();
  secrets = memorySecretStore();
  cloneRoot = await realpath(await mkdtemp(join(tmpdir(), 'spark-agent-repos-')));
  app = createHostedApp(t, issuer, {
    secrets,
    hostedRuns: {
      settings: { agent: null, workDir: null, repositories: [REPO, OTHER], testAgent: true },
      cloneRoot,
      cloneRepository: fakeClone,
    },
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await t.cleanup();
  await rm(cloneRoot, { recursive: true, force: true });
});

const ALL: CreateAgentTokenRequest = {
  name: 'FE Principal',
  repositories: [REPO.id],
  scopes: ['run:create', 'run:read', 'run:followup'],
  pullRequests: false,
  days: 30,
};

async function createToken(cookie: string, change: Partial<CreateAgentTokenRequest> = {}) {
  const created = await hostedRequest(app, 'post', '/api/hosted/agent-tokens', cookie)
    .send({ ...ALL, ...change })
    .expect(201);
  return created.body as { token: { id: string }; secret: string; signingKey: string };
}

function agent(method: 'get' | 'post', path: string, secret: string) {
  const client = request(app);
  return client[method](path)
    .connect('::1')
    .set('Host', PUBLIC_HOST)
    .set('Authorization', `Bearer ${secret}`);
}

function startRun(secret: string, body: Record<string, unknown> = {}) {
  return agent('post', '/api/agent/runs', secret).send({
    repo: REPO.name,
    task: 'Fix it',
    ...body,
  });
}

async function runsOf(id: string) {
  const { rows } = await t.db.query<{ id: string; status: string; source: string }>(
    `SELECT id, status, source FROM runs WHERE conversation_id = $1 ORDER BY created_at`,
    [id],
  );
  return rows;
}

describe('agent tokens', () => {
  it('are made and revoked by a signed-in person and shown once', async () => {
    const { cookie } = await signIn(app, issuer);
    const created = await createToken(cookie);
    expect(created.secret).toMatch(/^spark_agent_[A-Za-z0-9_-]{43}$/);
    expect(created.signingKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const listed = await hostedRequest(app, 'get', '/api/hosted/agent-tokens', cookie).expect(200);
    expect(listed.body.tokens).toEqual([
      expect.objectContaining({ id: created.token.id, name: 'FE Principal', yours: true }),
    ]);
    expect(JSON.stringify(listed.body)).not.toContain(created.secret);
    const other = await signIn(app, issuer, 'other@example.com');
    const theirs = await hostedRequest(app, 'get', '/api/hosted/agent-tokens', other.cookie);
    expect(theirs.body.tokens).toEqual([]);
    await hostedRequest(
      app,
      'delete',
      `/api/hosted/agent-tokens/${created.token.id}`,
      other.cookie,
    ).expect(404);
    const admin = await signIn(app, issuer, 'admin@example.com');
    const all = await hostedRequest(app, 'get', '/api/hosted/agent-tokens', admin.cookie);
    expect(all.body.tokens).toEqual([expect.objectContaining({ yours: false })]);
    await agent('get', '/api/agent/repositories', created.secret).expect(200);
    await hostedRequest(
      app,
      'delete',
      `/api/hosted/agent-tokens/${created.token.id}`,
      cookie,
    ).expect(204);
    await agent('get', '/api/agent/repositories', created.secret).expect(401);
  });

  it('refuses repositories Spark doesn’t list and pull requests without starting runs', async () => {
    const { cookie } = await signIn(app, issuer);
    await hostedRequest(app, 'post', '/api/hosted/agent-tokens', cookie)
      .send({ ...ALL, repositories: ['git.example.com/team/nope'] })
      .expect(400);
    await hostedRequest(app, 'post', '/api/hosted/agent-tokens', cookie)
      .send({ ...ALL, scopes: ['run:read'], pullRequests: true })
      .expect(400);
  });

  it('open only the agent routes, and nothing else opens them', async () => {
    const { cookie } = await signIn(app, issuer);
    const { secret } = await createToken(cookie);
    await agent('get', '/api/spark-run/runs', secret).expect(403);
    await agent('get', '/api/hosted/agent-tokens', secret).expect(403);
    await agent('get', '/api/hosted/me', secret).expect(403);
    await hostedRequest(app, 'get', '/api/agent/repositories', cookie).expect(403);
    const listed = await agent('get', '/api/agent/repositories', secret).expect(200);
    expect(listed.body).toMatchObject({
      repositories: [{ id: REPO.id, name: REPO.name }],
      pullRequests: false,
    });
  });
});

describe('agent runs', () => {
  it('start under the token’s owner as a message that is not the person’s', async () => {
    const { cookie } = await signIn(app, issuer);
    const { secret, token } = await createToken(cookie);
    const started = await startRun(secret).expect(201);
    const runId = started.body.runId as string;
    expect(started.body.run).toMatchObject({ runId, working: true, prUrl: null });
    expect(await runsOf(runId)).toEqual([
      expect.objectContaining({ status: 'queued', source: 'hosted_agent' }),
    ]);
    const owner = await t.db.query(
      `SELECT agent_token_id, publish FROM hosted_chat_owners WHERE conversation_id = $1`,
      [runId],
    );
    expect(owner.rows[0]).toEqual({ agent_token_id: token.id, publish: 'keep' });
    const shown = await hostedRequest(app, 'get', `/api/spark-run/chats/${runId}/view`, cookie);
    expect(shown.body).toMatchObject({ canAct: true, startedByYou: true });
    const audit = await t.db.query<{ payload: { by: { kind: string; tokenId: string } } }>(
      `SELECT l.payload FROM run_protocol_log l JOIN runs r ON r.id = l.run_id
       WHERE r.conversation_id = $1 AND l.method = 'spark/hosted_run'`,
      [runId],
    );
    expect(audit.rows[0]!.payload.by).toMatchObject({ kind: 'agent', tokenId: token.id });
  });

  it('follow the token’s scopes, repositories and pull request choice', async () => {
    const { cookie } = await signIn(app, issuer);
    const reader = await createToken(cookie, { scopes: ['run:read'] });
    await startRun(reader.secret).expect(403);
    const { secret } = await createToken(cookie);
    await startRun(secret, { repo: OTHER.name }).expect(400);
    await startRun(secret, { publish: 'pr' }).expect(403);
    const publisher = await createToken(cookie, { pullRequests: true });
    const started = await startRun(publisher.secret, { publish: 'pr' }).expect(201);
    expect(started.body.run.publish).toBe('pull_request');
  });

  it('are seen and changed only through the token that started them', async () => {
    const { cookie } = await signIn(app, issuer);
    const first = await createToken(cookie);
    const second = await createToken(cookie);
    const runId = (await startRun(first.secret).expect(201)).body.runId as string;
    await agent('get', `/api/agent/runs/${runId}`, second.secret).expect(404);
    await agent('post', `/api/agent/runs/${runId}/messages`, second.secret)
      .send({ text: 'More' })
      .expect(404);
    await agent('post', `/api/spark-run/chats/${runId}/cards/${randomUUID()}`, first.secret)
      .send({ answer: 'allow' })
      .expect(403);
    await agent('post', `/api/agent/runs/${runId}/messages`, first.secret)
      .send({ text: 'Also the tests' })
      .expect(201);
    expect((await runsOf(runId)).map((row) => row.source)).toEqual([
      'hosted_agent',
      'hosted_agent',
    ]);
  });

  it('start from a base branch that exists and refuse one that doesn’t', async () => {
    const { cookie } = await signIn(app, issuer);
    const { secret } = await createToken(cookie);
    const runId = (await startRun(secret, { baseBranch: 'release' }).expect(201)).body
      .runId as string;
    const chat = await t.db.query(`SELECT work_branch FROM conversations WHERE id = $1`, [runId]);
    expect(chat.rows[0]).toEqual({ work_branch: 'release' });
    const refused = await startRun(secret, { baseBranch: 'nope' }).expect(400);
    expect(refused.body.error).toBe('team/app has no branch named nope.');
    await startRun(secret, { baseBranch: '../main' }).expect(400);
    await startRun(secret, { baseBranch: 'HEAD' }).expect(400);
  });

  it('leave no token behind when its signing key can’t be made', async () => {
    const { cookie } = await signIn(app, issuer);
    const read = secrets.get.bind(secrets);
    vi.spyOn(secrets, 'get').mockImplementation(async (id) => {
      if (id === 'hosted:agent-signing') throw new Error('The secret store is locked.');
      return read(id);
    });
    await hostedRequest(app, 'post', '/api/hosted/agent-tokens', cookie).send(ALL).expect(500);
    const { rows } = await t.db.query(`SELECT 1 FROM hosted_agent_tokens`);
    expect(rows).toEqual([]);
  });

  it('keep a repeated start with the same request id to one run', async () => {
    const { cookie } = await signIn(app, issuer);
    const { secret } = await createToken(cookie);
    const requestId = randomUUID();
    const first = await startRun(secret, { requestId }).expect(201);
    const again = await startRun(secret, { requestId: requestId.toUpperCase() }).expect(201);
    expect(first.body.runId).toBe(requestId);
    expect(again.body.runId).toBe(requestId);
    expect(await runsOf(requestId)).toHaveLength(1);
    const followUp = { text: 'Also the tests', requestId: randomUUID() };
    await agent('post', `/api/agent/runs/${requestId}/messages`, secret).send(followUp).expect(201);
    await agent('post', `/api/agent/runs/${requestId.toUpperCase()}/messages`, secret)
      .send({ ...followUp, requestId: followUp.requestId.toUpperCase() })
      .expect(201);
    expect(await runsOf(requestId)).toHaveLength(2);
  });

  it('can’t reuse the id of a run another token or its person started', async () => {
    const { cookie } = await signIn(app, issuer);
    const first = await createToken(cookie);
    const second = await createToken(cookie);
    const requestId = randomUUID();
    await startRun(first.secret, { requestId }).expect(201);
    await startRun(second.secret, { requestId }).expect(409);
    expect(await runsOf(requestId)).toHaveLength(1);
    const own = randomUUID();
    await hostedRequest(app, 'post', '/api/spark-run/new-run', cookie)
      .send({ id: own, messageId: randomUUID(), task: 'Mine', repositoryId: REPO.id })
      .expect(201);
    await startRun(first.secret, { requestId: own }).expect(409);
    expect(await runsOf(own)).toHaveLength(1);
  });
});

function textOf(body: { result: { content: { text: string }[] } }): unknown {
  return JSON.parse(body.result.content[0]!.text);
}

describe('the agent MCP endpoint', () => {
  function mcp(secret: string, body: object) {
    return agent('post', '/api/agent/mcp', secret)
      .set('Accept', 'application/json, text/event-stream')
      .send(body);
  }

  it('lists the run tools and starts and reads a run', async () => {
    const { cookie } = await signIn(app, issuer);
    const { secret } = await createToken(cookie);
    const listed = await mcp(secret, { jsonrpc: '2.0', id: 1, method: 'tools/list' }).expect(200);
    expect(listed.body.result.tools.map((tool: { name: string }) => tool.name).sort()).toEqual([
      'get_run',
      'list_repositories',
      'send_followup',
      'start_coding_run',
      'stop_run',
    ]);
    const call = (name: string, args: unknown) =>
      mcp(secret, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name, arguments: args },
      }).expect(200);
    const started = await call('start_coding_run', { repo: REPO.id, task: 'Fix it' });
    const { runId } = textOf(started.body) as { runId: string };
    const read = await call('get_run', { runId });
    expect(textOf(read.body)).toMatchObject({ runId, working: true });
    const refused = await call('start_coding_run', { repo: OTHER.id, task: 'Fix it' });
    expect(refused.body.result).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'This agent token can’t use that repository.' }],
    });
  });
});

describe('run callbacks', () => {
  it('refuse an address that is not public https', async () => {
    const { cookie } = await signIn(app, issuer);
    const { secret } = await createToken(cookie);
    for (const callbackUrl of [
      'http://hooks.example.net/x',
      'https://localhost/x',
      'https://127.0.0.1/x',
      'https://user:pass@hooks.example.net/x',
      `https://${PUBLIC_HOST}/x`,
    ]) {
      await startRun(secret, { callbackUrl }).expect(400);
    }
  });

  it('needs Read runs to take a callback', async () => {
    const { cookie } = await signIn(app, issuer);
    const { secret } = await createToken(cookie, { scopes: ['run:create'] });
    const refused = await startRun(secret, { callbackUrl: 'https://hooks.example.net/spark' });
    expect(refused.status).toBe(403);
    const { rows } = await t.db.query(`SELECT 1 FROM hosted_agent_callbacks`);
    expect(rows).toEqual([]);
  });

  it('send one signed event when a run ends and retry a refused one', async () => {
    const { cookie } = await signIn(app, issuer);
    const { secret, signingKey } = await createToken(cookie);
    const callbackUrl = 'https://hooks.example.net/spark';
    const runId = (await startRun(secret, { callbackUrl }).expect(201)).body.runId as string;
    const sent: { url: string; body: string; headers: Record<string, string> }[] = [];
    let status = 200;
    const send: SendCallback = async (url, body, headers) => {
      sent.push({ url, body, headers });
      return status;
    };
    const deps = { db: t.db, workspaceId: t.workspaceId, secrets, send };
    const makeDue = () =>
      t.db.query(`UPDATE hosted_agent_callbacks SET next_at = now() WHERE conversation_id = $1`, [
        runId,
      ]);
    await sweepCallbacks(deps);
    expect(sent).toEqual([]);
    const quiet = await t.db.query<{ later: boolean }>(
      `SELECT next_at > now() AS later FROM hosted_agent_callbacks WHERE conversation_id = $1`,
      [runId],
    );
    expect(quiet.rows[0]).toEqual({ later: true });
    await t.db.query(
      `UPDATE runs SET status = 'failed', finished_at = now() WHERE conversation_id = $1`,
      [runId],
    );
    await makeDue();
    status = 500;
    await sweepCallbacks(deps);
    expect(sent).toHaveLength(1);
    const retry = await t.db.query(
      `SELECT attempts FROM hosted_agent_callbacks WHERE conversation_id = $1`,
      [runId],
    );
    expect(retry.rows[0]).toEqual({ attempts: 1 });
    await makeDue();
    status = 204;
    await sweepCallbacks(deps);
    await makeDue();
    await sweepCallbacks(deps);
    expect(sent).toHaveLength(2);
    const last = sent[1]!;
    expect(last.url).toBe(callbackUrl);
    expect(last.headers['x-spark-event']).toBe('run.failed');
    const body = JSON.parse(last.body) as { event: string; run: { runId: string } };
    expect(body).toMatchObject({ event: 'run.failed', run: { runId } });
    const [stamp, signature] = last.headers['x-spark-signature']!.split(',');
    const timestamp = stamp!.slice(2);
    const expected = createHmac('sha256', signingKey)
      .update(`${timestamp}.${last.body}`)
      .digest('hex');
    expect(signature).toBe(`v1=${expected}`);
    const quietFor = async () =>
      (
        await t.db.query<{ quiet_seconds: number }>(
          `SELECT quiet_seconds FROM hosted_agent_callbacks WHERE conversation_id = $1`,
          [runId],
        )
      ).rows[0]!.quiet_seconds;
    expect(await quietFor()).toBe(30);
    for (const wait of [60, 120, 240, 300, 300]) {
      await makeDue();
      await sweepCallbacks(deps);
      expect(await quietFor()).toBe(wait);
    }
    expect(sent).toHaveLength(2);
    await agent('post', `/api/agent/runs/${runId}/messages`, secret)
      .send({ text: 'One more thing' })
      .expect(201);
    expect(await quietFor()).toBe(15);
  });
});
