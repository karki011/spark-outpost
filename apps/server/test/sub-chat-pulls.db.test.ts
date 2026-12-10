import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listAttentionItems } from '../src/persistence/attention-items.ts';
import { trackedPullsOf, trackPull } from '../src/persistence/tracked-pulls.ts';
import { chatPullList } from '../src/pr-follow-up/view.ts';
import { addSubChat, emptyChat } from './sub-chat-fixtures.ts';
import { createTestDb, type TestDb } from './support.ts';

const HEAD = 'abcdef0123456789abcdef0123456789abcdef01';

let t: TestDb;
let parentId: string;
let subChatId: string;

beforeEach(async () => {
  t = await createTestDb();
  parentId = await emptyChat(t, 'Ship the widgets');
  subChatId = await addSubChat(t, parentId, 'Widget API');
  const tracked = await trackPull(t.db, {
    workspaceId: t.workspaceId,
    conversationId: subChatId,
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

describe('pull requests of sub-chats in the parent chat', () => {
  it('lists them apart, marked with their sub-chat', async () => {
    const list = await chatPullList(t.db, t.workspaceId, parentId);
    expect(list.watches).toEqual([]);
    expect(list.subChatWatches).toEqual([
      expect.objectContaining({
        number: 12,
        conversationId: subChatId,
        subChat: { id: subChatId, title: 'Widget API' },
      }),
    ]);
  });

  it('never makes them the parent chat’s own', async () => {
    expect(await trackedPullsOf(t.db, t.workspaceId, parentId)).toEqual([]);
    const parentItems = await listAttentionItems(t.db, t.workspaceId, parentId);
    expect(parentItems.filter((item) => item.kind === 'pr-clean')).toEqual([]);
    const subChatItems = await listAttentionItems(t.db, t.workspaceId, subChatId);
    expect(subChatItems.map((item) => item.kind)).toContain('pr-clean');
  });

  it('keeps the sub-chat’s own list unmarked and without sub-chat rows', async () => {
    const list = await chatPullList(t.db, t.workspaceId, subChatId);
    expect(list.subChatWatches).toEqual([]);
    expect(list.watches).toEqual([expect.objectContaining({ number: 12 })]);
    expect(list.watches[0]!.subChat).toBeUndefined();
  });
});
