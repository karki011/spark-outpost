import { describe, expect, it } from 'vitest';
import type { ConversationSummary, ThreadStatus } from '@spark-outpost/contracts';
import {
  leavingDeletedParents,
  markedTitle,
  nameInParent,
  parentMarkText,
  threadCountLabel,
} from './thread-tree.ts';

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

describe('thread count', () => {
  it('words one and several', () => {
    expect(threadCountLabel(1)).toBe('1 thread');
    expect(threadCountLabel(4)).toBe('4 threads');
  });
});

describe('flattened wording', () => {
  it('marks a thread with its parent', () => {
    expect(parentMarkText(sub('api', 0))).toBe('↳ Checkout rewrite');
    expect(markedTitle(sub('api', 0))).toBe('api ↳ Checkout rewrite');
    expect(nameInParent(sub('api', 0))).toBe('api in Checkout rewrite');
  });

  it('drops the camp name from the camp conversation where the camp is shown beside it', () => {
    const thread = sub('api', 0, 'working', {
      parent: { id: 'parent', title: 'Camp conversation · shop' },
    });
    expect(markedTitle(thread)).toBe('api ↳ Camp conversation · shop');
    expect(markedTitle(thread, true)).toBe('api ↳ Camp conversation');
    const own = chat('camp', { title: 'Camp conversation · shop' });
    expect(markedTitle(own)).toBe('Camp conversation · shop');
    expect(markedTitle(own, true)).toBe('Camp conversation');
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
