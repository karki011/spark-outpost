import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { insertApproval } from '../src/persistence/approvals.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { HOSTED_CLAUDE_SECRET } from '../src/hosted/claude-account.ts';
import { auditHostedOnce } from '../src/hosted/run-audit.ts';
import type { CloneRepository } from '../src/hosted/repo-projects.ts';
import { memorySecretStore } from '../src/setup/secrets.ts';
import { insertCommandApproval, sendDo } from './approval-support.ts';
import { fakeIssuer, type FakeIssuer } from './fake-oidc-issuer.ts';
import { createHostedApp, hostedRequest, signIn, type HostedApp } from './hosted-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const run = promisify(execFile);
const REPO = {
  id: 'git.example.com/team/app',
  name: 'team/app',
  url: 'https://git.example.com/team/app.git',
};
const TASK = 'Rename the settings page, and keep this sentence out of the audit';

let t: TestDb;
let issuer: FakeIssuer;
let app: HostedApp;
let cloneRoot: string;
let clones: string[];

const fakeClone: CloneRepository = async (repository, destination) => {
  clones.push(repository.id);
  await mkdir(destination, { recursive: true });
  await run('git', ['init', '-q', destination]);
};

beforeEach(async () => {
  t = await createTestDb();
  issuer = fakeIssuer();
  cloneRoot = await realpath(await mkdtemp(join(tmpdir(), 'spark-hosted-repos-')));
  clones = [];
  app = createHostedApp(t, issuer, {
    hostedRuns: {
      settings: { agent: null, workDir: null, repositories: [REPO], testAgent: true },
      cloneRoot,
      cloneRepository: fakeClone,
    },
  });
});

afterEach(async () => {
  await t.cleanup();
  await rm(cloneRoot, { recursive: true, force: true });
});

function startBody(id = randomUUID(), repositoryId: string | null = null) {
  return { id, messageId: randomUUID(), task: TASK, repositoryId };
}

async function start(cookie: string, body = startBody()) {
  await hostedRequest(app, 'post', '/api/spark-run/new-run', cookie).send(body).expect(201);
  return body.id;
}

function view(id: string, cookie: string | null) {
  return hostedRequest(app, 'get', `/api/spark-run/chats/${id}/view`, cookie);
}

function followUp(id: string, cookie: string | null, text = 'And the tests') {
  return hostedRequest(app, 'post', `/api/spark-run/chats/${id}/messages`, cookie).send({
    messageId: randomUUID(),
    text,
  });
}

function stop(id: string, cookie: string) {
  return hostedRequest(app, 'post', `/api/spark-run/chats/${id}/stop`, cookie);
}

function answer(id: string, cardId: string, cookie: string, choice: 'allow' | 'deny' = 'allow') {
  return hostedRequest(app, 'post', `/api/spark-run/chats/${id}/cards/${cardId}`, cookie).send({
    answer: choice,
  });
}

async function runsOf(id: string) {
  const { rows } = await t.db.query<{ id: string; status: string; source: string }>(
    `SELECT id, status, source FROM runs WHERE conversation_id = $1 ORDER BY created_at`,
    [id],
  );
  return rows;
}

async function auditOf(id: string) {
  const { rows } = await t.db.query<{ payload: unknown }>(
    `SELECT l.payload FROM run_protocol_log l JOIN runs r ON r.id = l.run_id
     WHERE r.conversation_id = $1 AND l.method = 'spark/hosted_run' ORDER BY l.seq`,
    [id],
  );
  return rows.map((row) => row.payload as { action: string; by: { email: string } });
}

describe('starting a run', () => {
  it('offers the deployer’s repositories and starts a run its starter owns', async () => {
    const { cookie } = await signIn(app, issuer);
    const options = await hostedRequest(app, 'get', '/api/spark-run/new-run', cookie).expect(200);
    expect(options.body).toEqual({
      canStart: true,
      reason: null,
      repositories: [{ id: REPO.id, name: REPO.name }],
      agents: [
        expect.objectContaining({ id: 'claude', defaultModel: 'default' }),
        expect.objectContaining({ id: 'zai', defaultModel: 'opus' }),
      ],
    });
    const id = await start(cookie);
    const runs = await runsOf(id);
    expect(runs).toEqual([expect.objectContaining({ status: 'queued', source: 'hosted' })]);
    const chat = await t.db.query<{ provider: string; overrides: unknown }>(
      `SELECT provider, overrides FROM conversations WHERE id = $1`,
      [id],
    );
    expect(chat.rows[0]).toEqual({
      provider: 'claude',
      overrides: { claude: { level: 'hands-off' } },
    });
    const shown = await view(id, cookie).expect(200);
    expect(shown.body).toMatchObject({ id, canAct: true, working: true, owner: 'Test Member' });
    expect(shown.body.entries[0]).toMatchObject({ kind: 'message', role: 'user', text: TASK });
    const audit = await auditOf(id);
    expect(audit).toEqual([expect.objectContaining({ action: 'hosted_start', repository: null })]);
    expect(audit[0]!.by.email).toBe('member@example.com');
    expect(JSON.stringify(audit)).not.toContain('Rename the settings page');
  });

  it('keeps a repeated start to one run, and refuses an id someone else holds', async () => {
    const { cookie } = await signIn(app, issuer);
    const body = startBody();
    await start(cookie, body);
    await start(cookie, body);
    expect(await runsOf(body.id)).toHaveLength(1);
    expect(await auditOf(body.id)).toHaveLength(1);
    const other = await signIn(app, issuer, 'other@example.com');
    await hostedRequest(app, 'post', '/api/spark-run/new-run', other.cookie)
      .send({ ...body, messageId: randomUUID() })
      .expect(409);
    expect(await runsOf(body.id)).toHaveLength(1);
  });

  it('clones a listed repository once and refuses one that is not listed', async () => {
    const { cookie } = await signIn(app, issuer);
    await Promise.all([
      start(cookie, startBody(randomUUID(), REPO.id)),
      start(cookie, startBody(randomUUID(), REPO.id)),
    ]);
    expect(clones).toEqual([REPO.id]);
    const { rows } = await t.db.query<{ root: string }>(
      `SELECT root_path AS root FROM projects WHERE workspace_id = $1`,
      [t.workspaceId],
    );
    expect(rows.map((row) => row.root)).toEqual([
      join(cloneRoot, 'git.example.com', 'team', 'app'),
    ]);
    await hostedRequest(app, 'post', '/api/spark-run/new-run', cookie)
      .send(startBody(randomUUID(), 'git.example.com/team/other'))
      .expect(400);
    await hostedRequest(app, 'post', '/api/spark-run/new-run', cookie)
      .send({ ...startBody(), extra: true })
      .expect(400);
  });

  it('says why it can’t start without a separate agent account', async () => {
    const bare = createHostedApp(t, issuer, {
      hostedRuns: {
        settings: { agent: null, workDir: null, repositories: [], testAgent: false },
        cloneRoot,
      },
    });
    const { cookie } = await signIn(bare, issuer);
    const options = await hostedRequest(bare, 'get', '/api/spark-run/new-run', cookie).expect(200);
    expect(options.body.canStart).toBe(false);
    await hostedRequest(bare, 'post', '/api/spark-run/new-run', cookie)
      .send(startBody())
      .expect(503);
  });

  it('runs Claude at Automatic with Spark’s defaults once the deployer adds a key', async () => {
    const secrets = memorySecretStore();
    const real = createHostedApp(t, issuer, {
      fixedRunProvider: null,
      secrets,
      hostedRuns: {
        settings: {
          agent: { name: 'spark-agent', home: '/home/spark-agent' },
          workDir: null,
          repositories: [],
          testAgent: false,
        },
        cloneRoot,
      },
    });
    const { cookie } = await signIn(real, issuer);
    const missing = await hostedRequest(real, 'get', '/api/spark-run/new-run', cookie);
    expect(missing.body).toMatchObject({ canStart: false, reason: expect.stringMatching(/key/) });
    await secrets.set(HOSTED_CLAUDE_SECRET, 'sk-ant-api03-test-only');
    const body = startBody();
    await hostedRequest(real, 'post', '/api/spark-run/new-run', cookie).send(body).expect(201);
    const { rows } = await t.db.query<{ provider: string; level: string; agent_mode: string }>(
      `SELECT provider, level, agent_mode FROM runs WHERE conversation_id = $1`,
      [body.id],
    );
    expect(rows).toEqual([
      { provider: 'claude', level: 'hands-off', agent_mode: expect.any(String) },
    ]);
    expect(rows[0]!.agent_mode).toBe('auto');
    const shown = await hostedRequest(real, 'get', `/api/spark-run/chats/${body.id}/view`, cookie);
    expect(JSON.stringify(shown.body)).not.toContain('sk-ant-api03-test-only');
  });
});

describe('who may do what', () => {
  it('lets others read a run, lets only its starter or an admin act, and hides unknown ids', async () => {
    const owner = await signIn(app, issuer);
    const id = await start(owner.cookie);
    const other = await signIn(app, issuer, 'other@example.com');
    const shown = await view(id, other.cookie).expect(200);
    expect(shown.body).toMatchObject({ canAct: false, startedByYou: false });
    expect((await view(id, owner.cookie).expect(200)).body.startedByYou).toBe(true);
    await followUp(id, other.cookie).expect(403);
    await stop(id, other.cookie).expect(403);
    await answer(id, randomUUID(), other.cookie).expect(403);
    await hostedRequest(app, 'put', `/api/conversations/${id}/tags`, other.cookie)
      .send({ tags: [{ key: 'area', value: 'web' }] })
      .expect(403);
    await hostedRequest(app, 'post', '/api/spark-run/work-items', other.cookie)
      .send({ conversationId: id })
      .expect(403);
    const tracked = await hostedRequest(app, 'post', '/api/spark-run/work-items', owner.cookie)
      .send({ conversationId: id })
      .expect(201);
    const item = `/api/spark-run/work-items/${tracked.body.id}`;
    await hostedRequest(app, 'patch', item, other.cookie).send({ title: 'Mine now' }).expect(403);
    await hostedRequest(app, 'delete', item, other.cookie).expect(403);
    await hostedRequest(app, 'get', item, other.cookie).expect(200);
    expect(await runsOf(id)).toHaveLength(1);

    const admin = await signIn(app, issuer, 'admin@example.com');
    expect((await view(id, admin.cookie).expect(200)).body.canAct).toBe(true);
    await hostedRequest(app, 'patch', item, admin.cookie).send({ title: 'Renamed' }).expect(200);
    const repeated = { messageId: randomUUID(), text: 'Once only' };
    for (let sent = 0; sent < 2; sent += 1) {
      await hostedRequest(app, 'post', `/api/spark-run/chats/${id}/messages`, admin.cookie)
        .send(repeated)
        .expect(201);
    }
    expect(await runsOf(id)).toHaveLength(2);
    expect((await auditOf(id)).filter((entry) => entry.action === 'hosted_message')).toHaveLength(
      1,
    );
    const audit = await auditOf(id);
    expect(audit.at(-1)).toMatchObject({
      action: 'hosted_message',
      by: { email: 'admin@example.com' },
    });

    const unknown = randomUUID();
    await view(unknown, other.cookie).expect(404);
    await followUp(unknown, admin.cookie).expect(404);
    await stop(unknown, admin.cookie).expect(404);
    await view(id, null).expect(401);
    await followUp(id, null).expect(401);
  });

  it('leaves a run started before owners existed to admins', async () => {
    const legacy = await createConversation(t.db, t.workspaceId, randomUUID());
    await sendDo(t, legacy.id, 'Old work');
    const member = await signIn(app, issuer);
    expect((await view(legacy.id, member.cookie).expect(200)).body.canAct).toBe(false);
    await followUp(legacy.id, member.cookie).expect(403);
    const admin = await signIn(app, issuer, 'admin@example.com');
    expect((await view(legacy.id, admin.cookie).expect(200)).body.canAct).toBe(true);
  });
});

describe('following up and stopping', () => {
  it('queues a follow-up behind a running turn and stops both', async () => {
    const { cookie } = await signIn(app, issuer);
    const id = await start(cookie);
    const [first] = await runsOf(id);
    await t.db.query(`UPDATE runs SET status = 'running' WHERE id = $1`, [first!.id]);
    await followUp(id, cookie).expect(201);
    const runs = await runsOf(id);
    expect(runs).toHaveLength(2);
    expect(runs[1]).toMatchObject({ status: 'queued', source: 'hosted' });
    await stop(id, cookie).expect(202);
    const after = await runsOf(id);
    expect(after[1]!.status).toBe('cancelled');
    await t.db.query(`UPDATE runs SET status = 'cancelled' WHERE conversation_id = $1`, [id]);
    await stop(id, cookie).expect(409);
    expect((await auditOf(id)).filter((entry) => entry.action === 'hosted_stop')).toHaveLength(2);
  });
});

describe('answering cards', () => {
  it('answers an ordinary card once, and leaves other cards to Spark Outpost', async () => {
    const { cookie } = await signIn(app, issuer);
    const id = await start(cookie);
    const [first] = await runsOf(id);
    await t.db.query(`UPDATE runs SET status = 'awaiting_approval' WHERE id = $1`, [first!.id]);
    const card = await insertCommandApproval(t, first!.id, cloneRoot, 'pnpm test');
    const question = await insertApproval(t.db, {
      runId: first!.id,
      toolCallId: 'c2',
      rpcId: null,
      kind: 'execute',
      title: 'Push',
      payload: { command: 'git push', cwd: cloneRoot, paths: [], diffs: [], truncated: false },
      options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
      reason: null,
    });
    const shown = await view(id, cookie).expect(200);
    expect(shown.body.cards).toEqual([
      expect.objectContaining({ id: card.id, answerable: true, reason: null }),
      expect.objectContaining({ id: question.id, answerable: false }),
    ]);
    await answer(id, question.id, cookie).expect(403);
    const other = await signIn(app, issuer, 'other@example.com');
    await answer(id, card.id, other.cookie).expect(403);
    await answer(id, card.id, cookie, 'deny').expect(200);
    await answer(id, card.id, cookie).expect(409);
    const { rows } = await t.db.query<{ status: string }>(
      `SELECT status FROM approvals WHERE id = $1`,
      [card.id],
    );
    expect(rows[0]!.status).not.toBe('pending');
    expect(await auditOf(id)).toContainEqual(
      expect.objectContaining({ action: 'hosted_card', approvalId: card.id, answer: 'deny' }),
    );
  });

  it('does not answer a card that belongs to another run', async () => {
    const { cookie } = await signIn(app, issuer);
    const mine = await start(cookie);
    const theirs = await start(cookie);
    const [run] = await runsOf(theirs);
    const card = await insertCommandApproval(t, run!.id, cloneRoot, 'ls');
    await answer(mine, card.id, cookie).expect(404);
  });
});

describe('recovering', () => {
  it('audits a start once when a retry finishes what a failed attempt began', async () => {
    const { cookie } = await signIn(app, issuer);
    const body = startBody();
    await createConversation(t.db, t.workspaceId, body.id);
    await t.db.query(
      `INSERT INTO hosted_chat_owners (conversation_id, user_id)
       SELECT $1, id FROM hosted_users WHERE email = 'member@example.com'`,
      [body.id],
    );
    await start(cookie, body);
    await start(cookie, body);
    const starts = (await auditOf(body.id)).filter((entry) => entry.action === 'hosted_start');
    expect(starts).toHaveLength(1);
  });

  it('writes one audit entry when the same action is audited at once', async () => {
    const { cookie } = await signIn(app, issuer);
    const id = await start(cookie);
    const [first] = await runsOf(id);
    const action = { action: 'hosted_message' } as const;
    await Promise.all(
      Array.from({ length: 6 }, () => auditHostedOnce(t.db, first!.id, { kind: 'local' }, action)),
    );
    const messages = (await auditOf(id)).filter((entry) => entry.action === 'hosted_message');
    expect(messages).toHaveLength(1);
  });

  it('labels each message by who asked it, for every reader', async () => {
    const owner = await signIn(app, issuer);
    const id = await start(owner.cookie);
    const admin = await signIn(app, issuer, 'admin@example.com');
    await followUp(id, admin.cookie).expect(201);
    const other = await signIn(app, issuer, 'other@example.com');
    const askers = async (cookie: string) => {
      const shown = await view(id, cookie).expect(200);
      return (shown.body.entries as { role: string; askedBy: string | null }[])
        .filter((entry) => entry.role === 'user')
        .map((entry) => entry.askedBy);
    };
    expect(await askers(owner.cookie)).toEqual(['you', 'other']);
    expect(await askers(admin.cookie)).toEqual(['starter', 'you']);
    expect(await askers(other.cookie)).toEqual(['starter', 'other']);
  });

  it('counts a run as working while any turn is still going', async () => {
    const { cookie } = await signIn(app, issuer);
    const id = await start(cookie);
    await followUp(id, cookie).expect(201);
    const [first, second] = await runsOf(id);
    await t.db.query(`UPDATE runs SET status = 'running' WHERE id = $1`, [first!.id]);
    await t.db.query(`UPDATE runs SET status = 'cancelled' WHERE id = $1`, [second!.id]);
    expect((await view(id, cookie).expect(200)).body).toMatchObject({
      working: true,
      status: 'working',
    });
  });

  it('gives up on a clone that never finishes, and a later start clones again', async () => {
    let calls = 0;
    const stalled: CloneRepository = async (repository, destination, token, signal) => {
      calls += 1;
      if (calls === 1) {
        await mkdir(destination, { recursive: true });
        await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
        await new Promise((resolve) => setTimeout(resolve, 50));
        await mkdir(join(destination, 'objects'), { recursive: true });
        await writeFile(join(destination, 'objects', 'pack'), 'late');
        throw new Error('stopped');
      }
      expect(signal.aborted).toBe(false);
      await fakeClone(repository, destination, token, signal);
    };
    const slow = createHostedApp(t, issuer, {
      hostedRuns: {
        settings: { agent: null, workDir: null, repositories: [REPO], testAgent: true },
        cloneRoot,
        cloneRepository: stalled,
        cloneDeadlineMs: 200,
      },
    });
    const { cookie } = await signIn(slow, issuer);
    await hostedRequest(slow, 'post', '/api/spark-run/new-run', cookie)
      .send(startBody(randomUUID(), REPO.id))
      .expect(502);
    await hostedRequest(slow, 'post', '/api/spark-run/new-run', cookie)
      .send(startBody(randomUUID(), REPO.id))
      .expect(201);
    expect(calls).toBe(2);
    const left = await readdir(join(cloneRoot, 'git.example.com', 'team'));
    expect(left).toEqual(['app']);
  });
});
