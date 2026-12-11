import { describe, expect, it } from 'vitest';
import type { ConversationSummary, ThreadStatus } from '@spark-outpost/contracts';
import {
  flatTree,
  leavingDeletedParents,
  markedTitle,
  nameInParent,
  parentMarkText,
  threadCountLabel,
  threadTree,
  treePlacement,
} from './thread-tree.ts';

const ARCHIVED = '2026-11-19T09:00:00.000Z';

const chat = (id: string, extra: Partial<ConversationSummary> = {}): ConversationSummary => ({
  id,
  title: id,
  updatedAt: '2026-11-20T10:00:00.000Z',
  projectIds: [],
  latestRun: null,
  archivedAt: null,
  pinnedAt: null,
  pinnedOrder: null,
  projectOrder: null,
  unread: false,
  needsInput: false,
  attention: null,
  titleSource: 'message',
  category: null,
  ...extra,
});

const sub = (
  id: string,
  position: number,
  status: ThreadStatus = 'working',
  extra: Partial<ConversationSummary> = {},
): ConversationSummary =>
  chat(id, {
    parent: { id: 'parent', title: 'Checkout rewrite' },
    thread: { position, status },
    ...extra,
  });

const ids = (chats: readonly ConversationSummary[] | undefined) => chats?.map((c) => c.id);

describe('threadTree', () => {
  it('nests threads under their parent in plan order and keeps them out of the roots', () => {
    const tree = threadTree([
      sub('tests', 3),
      chat('other'),
      sub('api', 0),
      chat('parent', { threadCount: 3 }),
      sub('ui', 2),
    ]);
    expect(ids(tree.roots)).toEqual(['other', 'parent']);
    expect(ids(tree.subs.get('parent'))).toEqual(['api', 'ui', 'tests']);
  });

  it('leaves a thread at the top when its parent is not listed', () => {
    const tree = threadTree([sub('api', 0), chat('other')]);
    expect(ids(tree.roots)).toEqual(['api', 'other']);
    expect(tree.subs.size).toBe(0);
  });

  it('leaves a thread at the top when its parent is archived', () => {
    const tree = threadTree([chat('parent', { archivedAt: ARCHIVED }), sub('api', 0)]);
    expect(ids(tree.roots)).toEqual(['parent', 'api']);
    expect(tree.subs.size).toBe(0);
  });

  it('keeps an archived thread out of the tree', () => {
    const tree = threadTree([
      chat('parent'),
      sub('api', 0),
      sub('ui', 1, 'done', { archivedAt: ARCHIVED }),
    ]);
    expect(ids(tree.roots)).toEqual(['parent', 'ui']);
    expect(ids(tree.subs.get('parent'))).toEqual(['api']);
  });

  it('keeps a chat whose parent was deleted at the top', () => {
    const orphan = chat('index', {
      formerParent: { title: 'Catalog cleanup' },
      thread: { position: 0, status: 'done' },
    });
    const tree = threadTree([orphan, chat('parent')]);
    expect(ids(tree.roots)).toEqual(['index', 'parent']);
  });

  it('never nests under a chat that is itself a thread', () => {
    const middle = sub('parent', 0, 'working', { parent: { id: 'top', title: 'Top' } });
    const tree = threadTree([middle, sub('api', 0)]);
    expect(ids(tree.roots)).toEqual(['parent', 'api']);
  });
});

describe('flatTree', () => {
  it('lists every chat at the top', () => {
    const tree = flatTree([chat('parent'), sub('api', 0)]);
    expect(ids(tree.roots)).toEqual(['parent', 'api']);
    expect(tree.subs.size).toBe(0);
  });
});

describe('thread count', () => {
  it('words one and several', () => {
    expect(threadCountLabel(1)).toBe('1 thread');
    expect(threadCountLabel(4)).toBe('4 threads');
  });
});

describe('treePlacement', () => {
  it('changes when a thread moves into or out of the tree', () => {
    const nested = treePlacement(threadTree([chat('parent'), sub('api', 0)]));
    const flat = treePlacement(flatTree([chat('parent'), sub('api', 0)]));
    expect(nested).toBe('api:parent');
    expect(flat).toBe('');
  });
});

describe('flattened wording', () => {
  it('marks a thread with its parent', () => {
    expect(parentMarkText(sub('api', 0))).toBe('↳ Checkout rewrite');
    expect(markedTitle(sub('api', 0))).toBe('api ↳ Checkout rewrite');
    expect(nameInParent(sub('api', 0))).toBe('api in Checkout rewrite');
  });

  it('reads was part of while its parent waits out the Undo of a delete', () => {
    const parent = chat('parent', { title: 'Checkout rewrite' });
    const listed = leavingDeletedParents(
      [parent, sub('api', 0), chat('other')],
      new Set(['parent']),
    );
    expect(listed.map((each) => each.id)).toEqual(['api', 'other']);
    expect(listed[0]?.parent).toBeUndefined();
    expect(parentMarkText(listed[0]!)).toBe('· was part of Checkout rewrite');
    expect(leavingDeletedParents([parent, sub('api', 0)], new Set())).toEqual([
      parent,
      sub('api', 0),
    ]);
  });

  it('says what a chat was part of once its parent is deleted', () => {
    const orphan = chat('index', { formerParent: { title: 'Catalog cleanup' } });
    expect(parentMarkText(orphan)).toBe('· was part of Catalog cleanup');
    expect(markedTitle(orphan)).toBe('index · was part of Catalog cleanup');
    expect(nameInParent(orphan)).toBe('index');
  });

  it('leaves an ordinary chat alone', () => {
    expect(parentMarkText(chat('plain'))).toBeNull();
    expect(markedTitle(chat('plain'))).toBe('plain');
  });
});
