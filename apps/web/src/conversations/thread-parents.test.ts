import { describe, expect, it } from 'vitest';
import type { ConversationSummary, ThreadStatus } from '@spark-outpost/contracts';
import { chat } from '../test/chat-fixtures.ts';
import {
  currentRowIds,
  hiddenThreadIds,
  threadsNeedingYou,
  threadsNeedYouText,
} from './thread-parents.ts';

const ARCHIVED = '2026-12-01T10:00:00.000Z';

function thread(
  id: string,
  parentId: string,
  status: ThreadStatus = 'working',
  extra: Partial<ConversationSummary> = {},
): ConversationSummary {
  return chat(id, {
    parent: { id: parentId, title: parentId },
    thread: { position: 0, status },
    ...extra,
  });
}

describe('hiddenThreadIds', () => {
  it('hides a thread whose camp conversation is in the list', () => {
    const chats = [chat('camp'), thread('page', 'camp'), chat('plain')];
    expect([...hiddenThreadIds(chats)]).toEqual(['page']);
  });

  it.each([
    ['is not in the loaded list', []],
    ['is archived', [chat('camp', { archivedAt: ARCHIVED })]],
    ['is a hidden workflow run', [chat('camp', { runChat: true })]],
  ])('keeps the row of a thread whose camp conversation %s', (_why, parents) => {
    expect(hiddenThreadIds([...parents, thread('page', 'camp')]).size).toBe(0);
  });

  it('keeps the row of a thread whose camp conversation was deleted', () => {
    const orphan = chat('page', {
      formerParent: { title: 'Orders refactor' },
      thread: { position: 0, status: 'done' },
    });
    expect(hiddenThreadIds([chat('camp'), orphan]).size).toBe(0);
  });

  it('keeps the row of a thread the user pinned', () => {
    const pinned = thread('page', 'camp', 'working', { pinnedAt: ARCHIVED });
    expect(hiddenThreadIds([chat('camp'), pinned]).size).toBe(0);
  });

  it('leaves an archived thread to History', () => {
    const archived = thread('page', 'camp', 'done', { archivedAt: ARCHIVED });
    expect(hiddenThreadIds([chat('camp'), archived]).size).toBe(0);
  });

  it('never hides a thread behind a chat that has no row itself', () => {
    const chats = [chat('camp'), thread('page', 'camp'), thread('deep', 'page')];
    expect([...hiddenThreadIds(chats)]).toEqual(['page']);
  });
});

describe('threadsNeedingYou', () => {
  it('counts the hidden threads that need the user, per camp conversation', () => {
    const chats = [
      chat('orders'),
      thread('page', 'orders', 'needs_you'),
      thread('docs', 'orders', 'needs_you'),
      thread('api', 'orders', 'working'),
      chat('search'),
      thread('index', 'search', 'ready_for_review'),
    ];
    expect([...threadsNeedingYou(chats)]).toEqual([['orders', 2]]);
  });

  it('leaves out a thread with a row of its own', () => {
    const pinned = thread('page', 'orders', 'needs_you', { pinnedAt: ARCHIVED });
    expect(threadsNeedingYou([chat('orders'), pinned]).size).toBe(0);
  });

  it('says how many need the user', () => {
    expect(threadsNeedYouText(1)).toBe('1 thread needs you');
    expect(threadsNeedYouText(3)).toBe('3 threads need you');
  });
});

describe('currentRowIds', () => {
  const chats = [chat('camp'), thread('page', 'camp'), chat('plain')];

  it('makes the camp conversation the current row of an open thread', () => {
    expect(currentRowIds(chats, ['page'])).toEqual(['camp']);
    expect(currentRowIds(chats, ['camp', 'page'])).toEqual(['camp']);
  });

  it('keeps other open chats, listed or not', () => {
    expect(currentRowIds(chats, ['plain', 'draft'])).toEqual(['plain', 'draft']);
  });
});
