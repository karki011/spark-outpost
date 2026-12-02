import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { conversationWorkRoots } from '../src/persistence/conversation-projects.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

it('lists the project checkout and the chat worktree, never a removed one', async () => {
  const chat = await startChat(t, 'In a worktree');
  const projectId = randomUUID();
  await t.db.query(
    `INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, 'app', '/repo')`,
    [projectId, t.workspaceId],
  );
  await t.db.query(
    'INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, 0)',
    [chat.conversationId, projectId],
  );
  const addWorktree = (path: string, removed: boolean) =>
    t.db.query(
      `INSERT INTO chat_worktrees (id, conversation_id, project_id, repo_root, path, branch,
         base_branch, base_commit, in_place, owns_branch, removed_at)
       VALUES ($1, $2, $3, '/repo', $4, $5, 'main', 'abc', false, true,
         CASE WHEN $6 THEN now() END)`,
      [randomUUID(), chat.conversationId, projectId, path, `spark/${randomUUID()}`, removed],
    );
  await addWorktree('/repo-wt/old', true);
  await addWorktree('/repo-wt/spark-1', false);

  expect(await conversationWorkRoots(t.db, chat.conversationId)).toEqual([
    '/repo',
    '/repo-wt/spark-1',
  ]);
});
