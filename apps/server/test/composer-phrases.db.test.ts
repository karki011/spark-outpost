import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, ORIGIN, LOCAL_HEADERS } from './app-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
let app: ReturnType<typeof createTestApp>;

beforeEach(async () => {
  t = await createTestDb();
  app = createTestApp(t, { fixedRunProvider: null });
});

afterEach(async () => {
  await t.cleanup();
});

async function linkProject(conversationId: string, projectId: string) {
  await t.db.query(
    `INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, 0)`,
    [conversationId, projectId],
  );
}

const phrases = (conversationId: string) =>
  request(app)
    .get('/api/composer/phrases')
    .query({ conversationId })
    .set(LOCAL_HEADERS)
    .set('Origin', ORIGIN);

describe('GET /api/composer/phrases', () => {
  it('lists lines the user typed in chats that share a project, never other sources', async () => {
    const projectId = randomUUID();
    await t.db.query(
      `INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, 'app', '/repo')`,
      [projectId, t.workspaceId],
    );
    const mine = await startChat(t, 'Run pnpm check and fix anything');
    const sibling = await startChat(t, 'Fix the flaky sign-ins test');
    const elsewhere = await startChat(t, 'Unrelated project words');
    const fromChat = await startChat(t, 'Text another chat wrote here');
    await linkProject(mine.conversationId, projectId);
    await linkProject(sibling.conversationId, projectId);
    await linkProject(fromChat.conversationId, projectId);
    await t.db.query(`UPDATE runs SET source = 'ui'`);
    await t.db.query(`UPDATE runs SET source = 'chat' WHERE id = $1`, [fromChat.runId]);
    const response = await phrases(mine.conversationId);
    expect(response.status).toBe(200);
    const texts = response.body.phrases.map((phrase: { text: string }) => phrase.text);
    expect(texts.sort()).toEqual([
      'Fix the flaky sign-ins test',
      'Run pnpm check and fix anything',
    ]);
    expect(texts).not.toContain('Unrelated project words');
    expect((await phrases(elsewhere.conversationId)).body.phrases).toEqual([
      { text: 'Unrelated project words', count: 1 },
    ]);
  });

  it('reads the chosen projects for a new chat that has no row yet', async () => {
    const projectId = randomUUID();
    await t.db.query(
      `INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, 'app', '/repo')`,
      [projectId, t.workspaceId],
    );
    const earlier = await startChat(t, 'Fix the flaky sign-ins test');
    await linkProject(earlier.conversationId, projectId);
    await t.db.query(`UPDATE runs SET source = 'ui'`);
    const response = await request(app)
      .get('/api/composer/phrases')
      .query({ conversationId: randomUUID(), projectIds: projectId })
      .set(LOCAL_HEADERS)
      .set('Origin', ORIGIN);
    expect(response.body.phrases).toEqual([{ text: 'Fix the flaky sign-ins test', count: 1 }]);
  });

  it('refuses an id that is not a UUID', async () => {
    expect((await phrases('nope')).status).toBe(400);
  });
});
