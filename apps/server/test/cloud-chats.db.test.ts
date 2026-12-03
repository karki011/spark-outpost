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

const fakeClone: CloneRepository = async (_repository, destination) => {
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
    fetch,
    deviceName: 'Test Mac',
  });
  client = localClient(
    createApp({
      ...testAppOptions(local, { secrets }),
      hostedSparks: sparks,
      hostedSparkLoopback: true,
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

async function startChat(task = 'Add a dark mode toggle', projectId: string | null = null) {
  const id = randomUUID();
  await client
    .send('post', '/api/cloud-chats', {
      id,
      messageId: randomUUID(),
      connectionId: sparkId,
      projectId,
      task,
    })
    .expect(201);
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
