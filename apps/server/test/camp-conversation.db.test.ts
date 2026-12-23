import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  carryCampConversation,
  isCampConversation,
  openCampConversation,
} from '../src/persistence/camp-conversations.ts';
import { deleteConversation, updateConversation } from '../src/persistence/conversation-actions.ts';
import { listConversations, sendUserMessage } from '../src/persistence/conversations.ts';
import { pruneEmptyConversations } from '../src/persistence/empty-conversations.ts';
import { withTransaction } from '../src/persistence/db.ts';
import { removeProject, restoreProject } from '../src/projects/project-removal.ts';
import { ProjectNotFoundError, updateProject } from '../src/projects/projects.ts';
import { threadNeeds } from '../src/threads/availability.ts';
import { moveOpenThreads, openThreadLines } from '../src/threads/open-threads.ts';
import { askNow, messageAsk } from './chat-ask-fixtures.ts';
import { addThread, emptyChat, turnIn } from './thread-fixtures.ts';
import { projectAt } from './thread-plan-fixtures.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let scratch: string;
let shop: { id: string; root: string };

beforeEach(async () => {
  t = await createTestDb();
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-camp-')));
  shop = await projectAt(t, scratch, 'shop');
});

afterEach(async () => {
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

async function campOf(projectId: string): Promise<string | null> {
  const { rows } = await t.db.query<{ camp_conversation_id: string | null }>(
    'SELECT camp_conversation_id FROM projects WHERE id = $1',
    [projectId],
  );
  return rows[0]?.camp_conversation_id ?? null;
}

async function chatRow(id: string) {
  const { rows } = await t.db.query<{
    title: string;
    pinned: boolean;
    archived: boolean;
    projects: string[];
  }>(
    `SELECT title, pinned_at IS NOT NULL AS pinned, archived_at IS NOT NULL AS archived,
       ARRAY(SELECT project_id::text FROM conversation_projects WHERE conversation_id = c.id)
         AS projects
     FROM conversations c WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

describe('a camp’s conversation', () => {
  it('is made on first open, pinned and linked to the camp, and reused after', async () => {
    const id = await openCampConversation(t.db, t.workspaceId, shop.id);

    expect(await campOf(shop.id)).toBe(id);
    expect(await chatRow(id)).toEqual({
      title: 'New chat',
      pinned: true,
      archived: false,
      projects: [shop.id],
    });
    expect(await isCampConversation(t.db, id)).toBe(true);
    expect(await openCampConversation(t.db, t.workspaceId, shop.id)).toBe(id);
  });

  it('stays out of the chat list until it has a message, like any empty chat', async () => {
    const id = await openCampConversation(t.db, t.workspaceId, shop.id);

    const listed = (await listConversations(t.db, t.workspaceId)).map((chat) => chat.id);
    expect(listed).not.toContain(id);
  });

  it('keeps its own title when the camp is renamed', async () => {
    const id = await openCampConversation(t.db, t.workspaceId, shop.id);
    await updateProject(t.db, t.workspaceId, shop.id, { name: 'storefront' });
    expect((await chatRow(id))?.title).toBe('New chat');
    await updateConversation(t.db, t.workspaceId, id, { title: 'Release planning' });
    await updateProject(t.db, t.workspaceId, shop.id, { name: 'web' });
    expect((await chatRow(id))?.title).toBe('Release planning');
  });

  it('is named by its first message, like any other chat', async () => {
    const id = await openCampConversation(t.db, t.workspaceId, shop.id);
    expect((await chatRow(id))?.title).toBe('New chat');

    await sendUserMessage(
      t.db,
      id,
      { id: randomUUID(), content: 'Add a dark mode to the settings page' },
      { provider: 'scripted' },
    );

    expect((await chatRow(id))?.title).toBe('Add a dark mode to the settings page');
  });

  it('is one conversation when two opens race', async () => {
    const ids = await Promise.all(
      Array.from({ length: 5 }, () => openCampConversation(t.db, t.workspaceId, shop.id)),
    );

    expect(new Set(ids).size).toBe(1);
    const { rows } = await t.db.query('SELECT 1 FROM conversation_projects WHERE project_id = $1', [
      shop.id,
    ]);
    expect(rows).toHaveLength(1);
  });

  it('comes back pinned when it was archived or unpinned', async () => {
    const id = await openCampConversation(t.db, t.workspaceId, shop.id);
    await updateConversation(t.db, t.workspaceId, id, { archived: true, pinned: false });

    expect(await openCampConversation(t.db, t.workspaceId, shop.id)).toBe(id);
    expect(await chatRow(id)).toMatchObject({ pinned: true, archived: false });
  });

  it('is made again after the old one is deleted', async () => {
    const first = await openCampConversation(t.db, t.workspaceId, shop.id);
    await deleteConversation(t.db, t.workspaceId, first);

    expect(await campOf(shop.id)).toBeNull();
    const second = await openCampConversation(t.db, t.workspaceId, shop.id);
    expect(second).not.toBe(first);
    expect(await campOf(shop.id)).toBe(second);
  });

  it('is never pruned as an empty chat', async () => {
    const id = await openCampConversation(t.db, t.workspaceId, shop.id);
    await t.db.query(`UPDATE conversations SET updated_at = now() - interval '3 days'`);

    await pruneEmptyConversations(t.db, t.workspaceId);

    expect(await chatRow(id)).not.toBeNull();
  });

  it('stays the camp’s after the camp is removed and restored', async () => {
    const id = await openCampConversation(t.db, t.workspaceId, shop.id);
    const removed = await removeProject(t.db, t.workspaceId, shop.id);

    expect(removed.project.campConversationId).toBe(id);
    await restoreProject(t.db, t.workspaceId, removed);
    expect(await campOf(shop.id)).toBe(id);
  });

  it('refuses a camp that does not exist', async () => {
    await expect(
      openCampConversation(t.db, t.workspaceId, '00000000-0000-4000-8000-000000000000'),
    ).rejects.toBeInstanceOf(ProjectNotFoundError);
  });
});

describe('who may start threads', () => {
  it('is any chat in a camp, not only the camp conversation', async () => {
    const camp = await openCampConversation(t.db, t.workspaceId, shop.id);
    const other = await emptyChat(t, 'Checkout bug');
    await t.db.query(
      'INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, 0)',
      [other, shop.id],
    );

    const campTurn = await turnIn(t, camp, 'running');
    const otherTurn = await turnIn(t, other, 'running');

    expect((await threadNeeds(t.db, { conversationId: camp, runId: campTurn })).threads).toBe(true);
    expect((await threadNeeds(t.db, { conversationId: other, runId: otherTurn })).threads).toBe(
      true,
    );
  });

  it('is never a chat with no camp, which has nowhere to cut a worktree', async () => {
    const loose = await emptyChat(t, 'Weekend idea');
    const turn = await turnIn(t, loose, 'running');

    expect((await threadNeeds(t.db, { conversationId: loose, runId: turn })).threads).toBe(false);
  });

  it('is never a thread, which cannot be a parent', async () => {
    const camp = await openCampConversation(t.db, t.workspaceId, shop.id);
    const thread = await addThread(t, camp, 'Orders API');
    const turn = await turnIn(t, thread, 'running');

    expect((await threadNeeds(t.db, { conversationId: thread, runId: turn })).threads).toBe(false);
  });
});

describe('a fresh chat continued from the camp conversation', () => {
  it('takes the camp link, the pin and the open threads, and leaves done ones', async () => {
    const camp = await openCampConversation(t.db, t.workspaceId, shop.id);
    const open = await addThread(t, camp, 'Orders API');
    const done = await addThread(t, camp, 'Docs');
    await t.db.query(
      `UPDATE threads SET started_at = now(), wrapped_up_at = now(),
         report = '{"status":"done"}'::jsonb, reported_at = now()
       WHERE conversation_id = $1`,
      [done],
    );
    await t.db.query('UPDATE conversations SET archived_at = now() WHERE id = $1', [done]);
    const fresh = await emptyChat(t, 'Camp conversation (continued)');

    await withTransaction(t.db, async (client) => {
      expect(await carryCampConversation(client, camp, fresh)).toBe(true);
      expect(await moveOpenThreads(client, camp, fresh)).toBe(1);
    });

    expect(await campOf(shop.id)).toBe(fresh);
    expect(await chatRow(fresh)).toMatchObject({ pinned: true });
    expect(await chatRow(camp)).toMatchObject({ pinned: false });
    const { rows } = await t.db.query<{ conversation_id: string; parent: string }>(
      `SELECT conversation_id, parent_conversation_id AS parent FROM threads ORDER BY position`,
    );
    expect(rows).toEqual([
      { conversation_id: open, parent: fresh },
      { conversation_id: done, parent: camp },
    ]);
    expect(await openThreadLines(t.db, fresh)).toEqual([
      expect.stringMatching(new RegExp(`^“Orders API” \\(${open}\\): `)),
    ]);
  });

  it('readdresses a report still waiting to the fresh chat', async () => {
    const camp = await openCampConversation(t.db, t.workspaceId, shop.id);
    const open = await addThread(t, camp, 'Orders API');
    const askId = await messageAsk(t, { id: open, title: 'Orders API' }, camp, 'Done.');
    const fresh = await emptyChat(t, 'Camp conversation (continued)');

    await withTransaction(t.db, (client) => moveOpenThreads(client, camp, fresh));

    expect((await askNow(t, askId)).to.id).toBe(fresh);
  });

  it('leaves an ordinary chat’s pin and threads alone', async () => {
    const chat = await emptyChat(t, 'Plain');
    const fresh = await emptyChat(t, 'Plain (continued)');

    expect(await carryCampConversation(t.db, chat, fresh)).toBe(false);
    expect(await chatRow(fresh)).toMatchObject({ pinned: false });
  });
});
