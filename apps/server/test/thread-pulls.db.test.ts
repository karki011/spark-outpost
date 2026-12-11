import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listAttentionItems } from '../src/persistence/attention-items.ts';
import { trackedPullsOf, trackPull } from '../src/persistence/tracked-pulls.ts';
import { chatPullList } from '../src/pr-follow-up/view.ts';
import { addThread, emptyChat } from './thread-fixtures.ts';
import { createTestDb, type TestDb } from './support.ts';

const HEAD = 'abcdef0123456789abcdef0123456789abcdef01';

let t: TestDb;
let parentId: string;
let threadChatId: string;

beforeEach(async () => {
  t = await createTestDb();
  parentId = await emptyChat(t, 'Ship the widgets');
  threadChatId = await addThread(t, parentId, 'Widget API');
  const tracked = await trackPull(t.db, {
    workspaceId: t.workspaceId,
    conversationId: threadChatId,
    taskId: null,
    host: 'github.com',
    owner: 'acme',
    repo: 'widgets',
    number: 12,
    url: 'https://github.com/acme/widgets/pull/12',
    branch: 'spark/widget-api',
    via: 'agent',
    by: null,
    runId: null,
    outside: false,
    followUp: true,
  });
  await t.db.query(
    `UPDATE pr_watches SET head_sha = $2, clean_head_sha = $2, clean_since = now()
     WHERE id = $1`,
    [tracked!.pull.id, HEAD],
  );
});

afterEach(async () => {
  await t.cleanup();
});

describe('pull requests of threads in the parent chat', () => {
  it('lists them apart, marked with their thread', async () => {
    const list = await chatPullList(t.db, t.workspaceId, parentId);
    expect(list.watches).toEqual([]);
    expect(list.threadWatches).toEqual([
      expect.objectContaining({
        number: 12,
        conversationId: threadChatId,
        thread: { id: threadChatId, title: 'Widget API' },
      }),
    ]);
  });

  it('never makes them the parent chat’s own', async () => {
    expect(await trackedPullsOf(t.db, t.workspaceId, parentId)).toEqual([]);
    const parentItems = await listAttentionItems(t.db, t.workspaceId, parentId);
    expect(parentItems.filter((item) => item.kind === 'pr-clean')).toEqual([]);
    const threadItems = await listAttentionItems(t.db, t.workspaceId, threadChatId);
    expect(threadItems.map((item) => item.kind)).toContain('pr-clean');
  });

  it('keeps the thread’s own list unmarked and without thread rows', async () => {
    const list = await chatPullList(t.db, t.workspaceId, threadChatId);
    expect(list.threadWatches).toEqual([]);
    expect(list.watches).toEqual([expect.objectContaining({ number: 12 })]);
    expect(list.watches[0]!.thread).toBeUndefined();
  });
});
