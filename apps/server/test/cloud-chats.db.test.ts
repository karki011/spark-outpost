import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cloudChatPageSchema, cloudTargetListSchema } from '@spark-outpost/contracts';
import { createApp } from '../src/api/app.ts';
import type { CloneRepository } from '../src/hosted/repo-projects.ts';
import { createHostedSparks, type HostedSparks } from '../src/hosted-sparks/service.ts';
import { cloudStartOf, failCloudStart, markCloudStart } from '../src/cloud-chats/store.ts';
import { archiveInactive } from '../src/workflow/archive-inactive.ts';
import { memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { insertCommandApproval } from './approval-support.ts';
import { localClient, testAppOptions } from './app-support.ts';
import { allowInBrowser, startLiveHostedSpark, type LiveHostedSpark } from './live-hosted-spark.ts';
import { createTestDb, type TestDb } from './support.ts';

const run = promisify(execFile);
const REPO_URL = 'https://git.example.com/team/app.git';

let local: TestDb;
let remote: TestDb;
let live: LiveHostedSpark;
let secrets: SecretStore;
let sparks: HostedSparks;
let folders: string[];
let client: ReturnType<typeof localClient>;
let sparkId: string;

let cloneGate: Promise<void> | null = null;
let optionsGate: Promise<void> | null = null;
let optionsReached = 0;
let optionsRefused = false;
let ackUnreadable = false;

const gatedFetch: typeof fetch = async (input, init) => {
  if (!String(input).endsWith('/api/spark-run/new-run')) return fetch(input, init);
  if (init?.method === 'POST') {
    const sent = await fetch(input, init);
    return ackUnreadable ? new Response('{"unexpected":true}', { status: sent.status }) : sent;
  }
  optionsReached += 1;
  if (optionsReached > 1 && optionsRefused) {
    return Response.json({ canStart: false, reason: 'Busy for a moment.', repositories: [] });
  }
  const answer = await fetch(input, init);
  await optionsGate;
  return answer;
};
let cloneFails = false;

const fakeClone: CloneRepository = async (_repository, destination) => {
  await cloneGate;
  if (cloneFails) throw new Error('clone failed');
  await mkdir(destination, { recursive: true });
  await run('git', ['init', '-q', destination]);
};

async function tempFolder(): Promise<string> {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'spark-cloud-chats-')));
  folders.push(folder);
  return folder;
}

async function project(origin: string | null): Promise<string> {
  const root = await tempFolder();
  await run('git', ['init', '-q', root]);
  if (origin) await run('git', ['-C', root, 'remote', 'add', 'origin', origin]);
  const id = randomUUID();
  await local.db.query(
    `INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, $3, $4)`,
    [id, local.workspaceId, 'team-app', root],
  );
  return id;
}

beforeEach(async () => {
  local = await createTestDb();
  remote = await createTestDb();
  folders = [];
  cloneGate = null;
  optionsGate = null;
  optionsReached = 0;
  optionsRefused = false;
  ackUnreadable = false;
  cloneFails = false;
  const cloneRoot = await tempFolder();
  live = await startLiveHostedSpark(remote, {
    settings: {
      agent: null,
      workDir: null,
      repositories: [{ id: 'git.example.com/team/app', name: 'team/app', url: REPO_URL }],
      testAgent: true,
    },
    cloneRoot,
    cloneRepository: fakeClone,
  });
  secrets = memorySecretStore();
  sparks = createHostedSparks({
    db: local.db,
    workspaceId: local.workspaceId,
    secrets,
    fetch: gatedFetch,
    deviceName: 'Test Mac',
  });
  client = localClient(
    createApp({
      ...testAppOptions(local, { secrets }),
      hostedSparks: sparks,
      hostedSparkLoopback: true,
      cloudChatStart: { timeoutMs: 300, deadlineMs: 1_500 },
    }),
  );
  const added = await client
    .send('post', '/api/hosted-sparks', { address: live.origin })
    .expect(201);
  sparkId = added.body.id as string;
  const flow = await client.send('post', `/api/hosted-sparks/${sparkId}/sign-in`).expect(200);
  await allowInBrowser(live, flow.body.authorizeUrl as string, await live.browserCookie());
  await sparks.settled(sparkId);
});

afterEach(async () => {
  await live.close();
  await local.cleanup();
  await remote.cleanup();
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })));
});

async function targets(projectId?: string) {
  const path = projectId
    ? `/api/cloud-chats/targets?projectId=${projectId}`
    : '/api/cloud-chats/targets';
  return cloudTargetListSchema.parse((await client.get(path).expect(200)).body).targets;
}

async function sendStart(task = 'Add a dark mode toggle', projectId: string | null = null) {
  const id = randomUUID();
  const sent = await client
    .send('post', '/api/cloud-chats', {
      id,
      messageId: randomUUID(),
      connectionId: sparkId,
      projectId,
      task,
    })
    .expect(201);
  expect(sent.body.start).toBe('starting');
  return id;
}

async function startChat(task = 'Add a dark mode toggle', projectId: string | null = null) {
  const id = await sendStart(task, projectId);
  await expect.poll(async () => (await page(id)).chat.start).toBe('started');
  return id;
}

async function page(id: string) {
  return cloudChatPageSchema.parse((await client.get(`/api/cloud-chats/${id}`).expect(200)).body);
}

describe('where a chat can run', () => {
  it('offers the cloud with no project, or for a project whose origin the Spark lists', async () => {
    expect(await targets()).toEqual([
      expect.objectContaining({ connectionId: sparkId, available: true, repository: null }),
    ]);
    const matching = await project('git@git.example.com:team/app.git');
    expect(await targets(matching)).toEqual([
      expect.objectContaining({ available: true, repository: 'git.example.com/team/app' }),
    ]);
    const other = await project('https://git.example.com/team/other.git');
    const [refused] = await targets(other);
    expect(refused).toMatchObject({ available: false });
    expect(refused!.reason).toMatch(/doesn’t offer team-app/);
    const noRemote = await project(null);
    expect((await targets(noRemote))[0]!.reason).toMatch(/no origin remote/);
    const localRemote = await project('file:///srv/git/app.git');
    expect((await targets(localRemote))[0]).toMatchObject({ available: false });
    const otherId = randomUUID();
    await client
      .send('post', '/api/cloud-chats', {
        id: otherId,
        messageId: randomUUID(),
        connectionId: sparkId,
        projectId: other,
        task: 'x',
      })
      .expect(400);
  });
});

describe('a cloud chat', () => {
  it('starts on the hosted Spark and is read, followed up, stopped and answered from here', async () => {
    const matching = await project(REPO_URL);
    const id = await startChat('Add a dark mode toggle\nwith a test', matching);
    const first = await page(id);
    expect(first.problem).toBeNull();
    expect(first.chat).toMatchObject({ title: 'Add a dark mode toggle', projectId: matching });
    expect(first.view?.entries[0]).toMatchObject({ kind: 'message', role: 'user', askedBy: 'you' });
    expect(first.view?.canAct).toBe(true);
    expect(first.view?.publish).toBe('pull_request');
    const owner = await remote.db.query<{ publish: string }>(
      `SELECT publish FROM hosted_chat_owners WHERE conversation_id = $1`,
      [id],
    );
    expect(owner.rows[0]?.publish).toBe('pull_request');

    const sent = await client
      .send('post', `/api/cloud-chats/${id}/messages`, {
        messageId: randomUUID(),
        text: 'And the docs',
      })
      .expect(201);
    expect(JSON.stringify(sent.body)).toContain('And the docs');

    const { rows } = await remote.db.query<{ id: string }>(
      `SELECT id FROM runs WHERE conversation_id = $1 ORDER BY created_at LIMIT 1`,
      [id],
    );
    await remote.db.query(`UPDATE runs SET status = 'awaiting_approval' WHERE id = $1`, [
      rows[0]!.id,
    ]);
    const card = await insertCommandApproval(remote, rows[0]!.id, '/tmp', 'pnpm test');
    const withCard = await page(id);
    expect(withCard.view?.cards).toEqual([
      expect.objectContaining({ id: card.id, answerable: true }),
    ]);
    await client
      .send('post', `/api/cloud-chats/${id}/cards/${card.id}`, { answer: 'deny' })
      .expect(200);
    await client.send('post', `/api/cloud-chats/${id}/stop`).expect(200);
  });

  it('never becomes a local conversation, run, card or attention item', async () => {
    const id = await startChat();
    await client.send('post', `/api/cloud-chats/${id}/messages`, {
      messageId: randomUUID(),
      text: 'More',
    });
    for (const table of ['conversations', 'runs', 'approvals', 'messages', 'chat_queue']) {
      const { rowCount } = await local.db.query(`SELECT 1 FROM ${table}`);
      expect([table, rowCount]).toEqual([table, 0]);
    }
    const conversations = await client.get('/api/conversations').expect(200);
    expect(JSON.stringify(conversations.body)).not.toContain(id);
    const attention = await client.get('/api/attention').expect(200);
    expect(JSON.stringify(attention.body)).not.toContain(id);
    await local.db.query(`UPDATE cloud_chats SET updated_at = now() - interval '60 days'`);
    await archiveInactive(local.db, local.workspaceId);
    expect((await page(id)).chat.archived).toBe(false);
    await client.get(`/api/conversations/${id}`).expect(404);
  });

  it('renames, archives and deletes only the local entry', async () => {
    const id = await startChat();
    await client.send('patch', `/api/cloud-chats/${id}`, { title: 'Mine' }).expect(200);
    await client.send('patch', `/api/cloud-chats/${id}`, { archived: true }).expect(200);
    const renamed = await page(id);
    expect(renamed.chat).toMatchObject({ title: 'Mine', archived: true });
    expect(renamed.view?.title).not.toBe('Mine');
    await client.send('delete', `/api/cloud-chats/${id}`).expect(204);
    await client.get(`/api/cloud-chats/${id}`).expect(404);
    const { rowCount } = await remote.db.query(`SELECT 1 FROM conversations WHERE id = $1`, [id]);
    expect(rowCount).toBe(1);
  });

  it('stays listed and asks to sign in when signed out or removed', async () => {
    const id = await startChat();
    await client.send('post', `/api/hosted-sparks/${sparkId}/sign-out`).expect(200);
    const signedOut = await page(id);
    expect(signedOut.view).toBeNull();
    expect(signedOut.problem).toBe('Sign in to Team Spark to see this chat.');
    await client
      .send('post', `/api/cloud-chats/${id}/messages`, { messageId: randomUUID(), text: 'Hi' })
      .expect(409);
    await client.send('delete', `/api/hosted-sparks/${sparkId}`).expect(200);
    const removed = await page(id);
    expect(removed.chat.connectionId).toBeNull();
    expect(removed.problem).toBe('Sign in to Team Spark to see this chat.');
    const list = await client.get('/api/cloud-chats').expect(200);
    expect(list.body.chats).toHaveLength(1);
  });
});

function held(): () => void {
  let release = () => {};
  cloneGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return release;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function hostedCount(table: 'conversations' | 'runs', id: string): Promise<number> {
  const column = table === 'conversations' ? 'id' : 'conversation_id';
  const { rowCount } = await remote.db.query(`SELECT 1 FROM ${table} WHERE ${column} = $1`, [id]);
  return rowCount ?? 0;
}

describe('starting while the hosted Spark clones', () => {
  it('stays Starting through a timeout and picks the run up when it appears', async () => {
    const release = held();
    const id = await sendStart('Slow clone', await project(REPO_URL));
    await wait(600);
    const waiting = await page(id);
    expect(waiting.chat.start).toBe('starting');
    expect(waiting.view).toBeNull();
    expect(waiting.problem).toBeNull();
    release();
    await expect.poll(async () => (await page(id)).chat.start, { timeout: 10_000 }).toBe('started');
    expect((await page(id)).view?.entries[0]).toMatchObject({ kind: 'message', role: 'user' });
    expect(await hostedCount('conversations', id)).toBe(1);
  });

  it('fails after the deadline, and Retry reuses the ids without a second run', async () => {
    const release = held();
    const id = await sendStart('Slower clone', await project(REPO_URL));
    await wait(1_800);
    const failed = await page(id);
    expect(failed.chat).toMatchObject({ start: 'failed' });
    expect(failed.chat.startError).toMatch(/didn’t start this chat/);
    await client
      .send('post', `/api/cloud-chats/${id}/messages`, { messageId: randomUUID(), text: 'Hi' })
      .expect(409);
    release();
    await expect.poll(() => hostedCount('conversations', id), { timeout: 10_000 }).toBe(1);
    await client.send('post', `/api/cloud-chats/${id}/retry`).expect(200);
    await expect.poll(async () => (await page(id)).chat.start, { timeout: 10_000 }).toBe('started');
    expect(await hostedCount('conversations', id)).toBe(1);
    expect(await hostedCount('runs', id)).toBe(1);
  });

  it('fails with the hosted Spark’s reason when it refuses, and Retry starts it', async () => {
    cloneFails = true;
    const id = await sendStart('Broken clone', await project(REPO_URL));
    await expect.poll(async () => (await page(id)).chat.start, { timeout: 10_000 }).toBe('failed');
    expect((await page(id)).chat.startError).toEqual(expect.any(String));
    expect(await hostedCount('conversations', id)).toBe(0);
    cloneFails = false;
    await client.send('post', `/api/cloud-chats/${id}/retry`).expect(200);
    await expect.poll(async () => (await page(id)).chat.start, { timeout: 10_000 }).toBe('started');
    expect(await hostedCount('conversations', id)).toBe(1);
  });
});

describe('a start that failed late', () => {
  it('stays starting when the start is answered with something unreadable, then finds the run', async () => {
    ackUnreadable = true;
    const id = await sendStart('Odd answer');
    await expect.poll(async () => (await page(id)).chat.start, { timeout: 10_000 }).toBe('started');
    expect(await hostedCount('conversations', id)).toBe(1);
  });

  it('answers a start repeated while the first still checks the target with the one chat', async () => {
    let release = () => {};
    optionsGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const projectId = await project(REPO_URL);
    const body = {
      id: randomUUID(),
      messageId: randomUUID(),
      connectionId: sparkId,
      projectId,
      task: 'Twice',
    };
    const first = client.send('post', '/api/cloud-chats', body).then((r) => r);
    await expect.poll(() => optionsReached).toBe(1);
    optionsRefused = true;
    const repeat = client.send('post', '/api/cloud-chats', body).then((r) => r);
    const settling = client.send('post', `/api/cloud-chats/${body.id}/settle`).then((r) => r);
    await new Promise((resolve) => setTimeout(resolve, 200));
    release();
    const answers = await Promise.all([first, repeat]);
    expect((await settling).body.chat.id).toBe(body.id);
    optionsRefused = false;
    expect(answers.map((answer) => [answer.status, answer.body.id])).toEqual([
      [201, body.id],
      [201, body.id],
    ]);
    const later = await client.send('post', '/api/cloud-chats', body).expect(201);
    expect(later.body.id).toBe(body.id);
    await expect
      .poll(async () => (await page(body.id)).chat.start, { timeout: 10_000 })
      .toBe('started');
    expect((await client.get('/api/cloud-chats').expect(200)).body.chats).toHaveLength(1);
    expect(await hostedCount('conversations', body.id)).toBe(1);
    expect(await hostedCount('runs', body.id)).toBe(1);
  });

  const plainStart = (task: string) => {
    const ids = { id: randomUUID(), messageId: randomUUID() };
    return { ...ids, connectionId: sparkId, projectId: null, task };
  };

  it('settles a start without creating one, and refuses that id afterwards', async () => {
    const body = plainStart('Never arrived');
    const settled = await client.send('post', `/api/cloud-chats/${body.id}/settle`).expect(200);
    expect(settled.body).toEqual({ chat: null });
    await client.send('post', '/api/cloud-chats', body).expect(400);
    expect((await client.get('/api/cloud-chats').expect(200)).body.chats).toEqual([]);
    expect(await hostedCount('conversations', body.id)).toBe(0);
  });

  it('refuses an id again once its start was refused, even when the target is back', async () => {
    const body = plainStart('Refused once');
    optionsReached = 1;
    optionsRefused = true;
    await client.send('post', '/api/cloud-chats', body).expect(400);
    optionsRefused = false;
    await client.send('post', '/api/cloud-chats', body).expect(400);
    await client.send('post', '/api/cloud-chats', { ...body, id: randomUUID() }).expect(201);
    expect((await client.get('/api/cloud-chats').expect(200)).body.chats).toHaveLength(1);
  });

  it('answers a repeated start with the chat it already saved, even when the target is gone', async () => {
    const id = randomUUID();
    const body = {
      id,
      messageId: randomUUID(),
      connectionId: sparkId,
      projectId: null,
      task: 'Once',
    };
    await client.send('post', '/api/cloud-chats', body).expect(201);
    const other = await project('https://git.example.com/team/other.git');
    const again = await client
      .send('post', '/api/cloud-chats', { ...body, projectId: other })
      .expect(201);
    expect(again.body.id).toBe(id);
    expect((await client.get('/api/cloud-chats').expect(200)).body.chats).toHaveLength(1);
  });

  it('never fails a start that Retry has sent again since', async () => {
    const release = held();
    const id = await sendStart('Raced clone', await project(REPO_URL));
    const before = await cloudStartOf(local.db, local.workspaceId, id);
    await markCloudStart(local.db, local.workspaceId, id, 'starting');
    expect(await failCloudStart(local.db, local.workspaceId, id, before.attempt, 'late')).toBe(
      false,
    );
    expect((await page(id)).chat.start).toBe('starting');
    const now = await cloudStartOf(local.db, local.workspaceId, id);
    expect(await failCloudStart(local.db, local.workspaceId, id, now.attempt, 'late')).toBe(true);
    expect((await page(id)).chat).toMatchObject({ start: 'failed', startError: 'late' });
    release();
    await expect.poll(() => hostedCount('conversations', id), { timeout: 10_000 }).toBe(1);
  });
});

async function connectAgain(email?: string): Promise<string> {
  const added = await client
    .send('post', '/api/hosted-sparks', { address: live.origin })
    .expect(201);
  const id = added.body.id as string;
  const flow = await client.send('post', `/api/hosted-sparks/${id}/sign-in`).expect(200);
  await allowInBrowser(live, flow.body.authorizeUrl as string, await live.browserCookie(email));
  await sparks.settled(id);
  return id;
}

describe('reconnecting a removed hosted Spark', () => {
  it('brings its cloud chats back when the same Spark is signed in again', async () => {
    const id = await startChat();
    await client.send('delete', `/api/hosted-sparks/${sparkId}`).expect(200);
    const again = await connectAgain();
    const back = await page(id);
    expect(back.chat.connectionId).toBe(again);
    expect(back.problem).toBeNull();
    expect(back.view?.canAct).toBe(true);
  });

  it('shows a chat read-only to another account and refuses changes cleanly', async () => {
    const id = await startChat();
    await client.send('delete', `/api/hosted-sparks/${sparkId}`).expect(200);
    await connectAgain('other@example.com');
    const other = await page(id);
    expect(other.problem).toBeNull();
    expect(other.view?.canAct).toBe(false);
    await client
      .send('post', `/api/cloud-chats/${id}/messages`, { messageId: randomUUID(), text: 'Hi' })
      .expect(403);
  });
});

describe('an unreachable hosted Spark', () => {
  it('is still offered and is connected again after a request goes through', async () => {
    await local.db.query(
      `UPDATE hosted_spark_connections SET status = 'unreachable', status_message = 'Down'`,
    );
    expect((await targets())[0]).toMatchObject({ available: true });
    const list = await client.get('/api/hosted-sparks').expect(200);
    expect(list.body.connections[0]).toMatchObject({ status: 'connected', statusMessage: null });
  });
});
