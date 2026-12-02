import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prWatchListSchema, taskLinkSchema } from '@spark-outpost/contracts';
import { runTask } from '../src/persistence/tasks.ts';
import { memorySecretStore } from '../src/setup/secrets.ts';
import { createTaskRecorder } from '../src/workflow/task-recorder.ts';
import { createTestApp, LOCAL_HEADERS, ORIGIN } from './app-support.ts';
import {
  agentOpens,
  audited,
  chatOnBranch,
  tracked,
  type TrackedChat,
} from './pr-tracking-support.ts';
import { startChat, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let base: string;
let chat: TrackedChat;
let app: ReturnType<typeof createTestApp>;

const WIDGETS_7 = 'https://github.com/acme/widgets/pull/7';
const WIDGETS_8 = 'https://github.com/acme/widgets/pull/8';
const GADGETS_3 = 'https://github.com/acme/gadgets/pull/3';

beforeEach(async () => {
  t = await createTestDb();
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'spark-track-here-')));
  chat = await chatOnBranch(t, base, 'widgets');
  app = createTestApp(t, { secrets: memorySecretStore(), fetch });
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
  await t.cleanup();
});

async function mentioned(...urls: string[]): Promise<string> {
  const recorder = createTaskRecorder(t.db, chat.runId, 'Look at these', async () => null);
  await recorder.observe({ kind: 'step_started', name: 'Read', tool: true });
  await recorder.replied(urls.join('\n'));
  return (await runTask(t.db, chat.runId))!.taskId;
}

const track = (conversationId: string, url: string) =>
  request(app)
    .post(`/api/conversations/${conversationId}/pull-requests/track`)
    .set(LOCAL_HEADERS)
    .set('Origin', ORIGIN)
    .send({ url });

async function linksOf(taskId: string) {
  const response = await request(app).get(`/api/tasks/${taskId}`).set(LOCAL_HEADERS);
  expect(response.status).toBe(200);
  return (response.body.links as unknown[]).map((link) => taskLinkSchema.parse(link));
}

describe('Track here on a pull request the agent mentioned', () => {
  it('tracks any number of them in this chat, without follow-up or a branch of its own', async () => {
    await mentioned(WIDGETS_7, WIDGETS_8);
    expect((await track(chat.conversationId, WIDGETS_7)).status).toBe(200);
    const response = await track(chat.conversationId, WIDGETS_8);
    expect(response.status).toBe(200);
    expect(prWatchListSchema.parse(response.body).watches).toHaveLength(2);

    const pulls = await tracked(t, chat.conversationId);
    expect(pulls.map((pull) => [pull.number, pull.openedVia, pull.followUp, pull.branch])).toEqual([
      [7, 'linked', false, ''],
      [8, 'linked', false, ''],
    ]);
    expect((await audited(t, chat.conversationId)).at(-1)).toMatchObject({
      method: 'ship/pr_tracked',
      payload: { outcome: 'tracked', via: 'linked', watched: false },
    });
  });

  it('is offered only for a pull request in one of the chat’s repositories', async () => {
    const taskId = await mentioned(WIDGETS_7, GADGETS_3);
    const links = await linksOf(taskId);
    expect(links.map((link) => [link.url, link.pull])).toEqual([
      [WIDGETS_7, { openedIn: null, trackable: true }],
      [GADGETS_3, { openedIn: null, trackable: false }],
    ]);
    const refused = await track(chat.conversationId, GADGETS_3);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/not in one of this chat/);
    expect(await tracked(t, chat.conversationId)).toEqual([]);
  });

  it('refuses a pull request number GitHub could never have, before storing anything', async () => {
    const refused = await track(
      chat.conversationId,
      'https://github.com/acme/widgets/pull/2147483648',
    );
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/not a GitHub pull request/);
    expect(await tracked(t, chat.conversationId)).toEqual([]);
  });

  it('names the chat that already has it and leaves it there', async () => {
    const other = await startChat(t, 'Rename the projects page');
    await agentOpens(t, { ...chat, ...other }, WIDGETS_7);
    await t.db.query(`UPDATE conversations SET title = 'Rename projects' WHERE id = $1`, [
      other.conversationId,
    ]);
    const taskId = await mentioned(WIDGETS_7);

    expect((await linksOf(taskId))[0]!.pull).toEqual({
      openedIn: { conversationId: other.conversationId, title: 'Rename projects' },
      trackable: false,
    });
    const response = await track(chat.conversationId, WIDGETS_7);
    expect(response.status).toBe(409);
    expect(response.body.openedIn).toEqual({
      conversationId: other.conversationId,
      title: 'Rename projects',
    });
    expect(await tracked(t, chat.conversationId)).toEqual([]);
    expect(await tracked(t, other.conversationId)).toMatchObject([{ number: 7 }]);
  });
});
