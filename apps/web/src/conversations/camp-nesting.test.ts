import { describe, expect, it } from 'vitest';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { nestCamp, nestThreads } from './camp-nesting.ts';

const CAMP = 'c0000000-0000-4000-8000-000000000001';

const chat = (id: string, parent?: string): ConversationSummary => ({
  id,
  title: id,
  updatedAt: '2026-12-01T10:00:00.000Z',
  projectIds: ['web'],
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
  ...(parent ? { parent: { id: parent, title: parent } } : {}),
});

const ids = (rows: readonly ConversationSummary[]) => rows.map((row) => row.id);

describe('nestThreads', () => {
  it('puts the camp conversation threads first', () => {
    const result = nestThreads([chat('plain'), chat('a', CAMP), chat('b', CAMP)], CAMP);
    expect(ids(result.rows)).toEqual(['a', 'b', 'plain']);
    expect([...result.nested].sort()).toEqual(['a', 'b']);
  });

  it('places a lead’s threads directly under it', () => {
    const rows = [chat('one', 'lead'), chat('lead'), chat('loose'), chat('two', 'lead')];
    const result = nestThreads(rows, CAMP);
    expect(ids(result.rows)).toEqual(['lead', 'one', 'two', 'loose']);
    expect([...result.nested].sort()).toEqual(['one', 'two']);
  });

  it('keeps several leads apart', () => {
    const rows = [chat('x'), chat('y'), chat('x1', 'x'), chat('y1', 'y')];
    expect(ids(nestThreads(rows, CAMP).rows)).toEqual(['x', 'x1', 'y', 'y1']);
  });

  it('leaves a chat with no parent at the top level', () => {
    const result = nestThreads([chat('a'), chat('b')], CAMP);
    expect(ids(result.rows)).toEqual(['a', 'b']);
    expect(result.nested.size).toBe(0);
  });

  it('leaves a thread whose parent is not shown at the top level', () => {
    const result = nestThreads([chat('orphan', 'gone')], CAMP);
    expect(ids(result.rows)).toEqual(['orphan']);
    expect(result.nested.size).toBe(0);
  });

  it('nests under the camp conversation even when its row is absent', () => {
    const result = nestThreads([chat('a', CAMP)], CAMP);
    expect(result.nested.has('a')).toBe(true);
  });

  it('keeps every row when a thread names another thread', () => {
    const rows = [chat('lead'), chat('mid', 'lead'), chat('deep', 'mid')];
    expect(ids(nestThreads(rows, CAMP).rows).sort()).toEqual(['deep', 'lead', 'mid']);
  });

  it('nests nothing when the camp has no conversation', () => {
    const result = nestThreads([chat('a'), chat('b')], null);
    expect(result.nested.size).toBe(0);
  });
});

describe('nestCamp', () => {
  it('keeps children with a pinned thread and its parent', () => {
    const lists = nestCamp(
      [chat('mid', 'lead')],
      [chat('leaf', 'deep'), chat('lead'), chat('deep', 'mid'), chat('loose')],
      CAMP,
    );
    expect(ids(lists.pinned.rows)).toEqual(['lead', 'mid', 'deep', 'leaf']);
    expect([...lists.pinned.nested]).toEqual(['mid', 'deep', 'leaf']);
    expect(ids(lists.rest.rows)).toEqual(['loose']);
  });
  it('keeps an unpinned thread under its pinned parent', () => {
    const lists = nestCamp([chat('lead')], [chat('loose'), chat('piece', 'lead')], CAMP);
    expect(ids(lists.pinned.rows)).toEqual(['lead', 'piece']);
    expect([...lists.pinned.nested]).toEqual(['piece']);
    expect(ids(lists.rest.rows)).toEqual(['loose']);
  });

  it('keeps the camp conversation threads above a pinned chat', () => {
    const lists = nestCamp(
      [chat('pin')],
      [chat('a', CAMP), chat('b', 'other'), chat('other')],
      CAMP,
    );
    expect(ids(lists.pinned.rows)).toEqual(['a', 'pin']);
    expect([...lists.pinned.nested]).toEqual(['a']);
    expect(ids(lists.rest.rows)).toEqual(['other', 'b']);
  });
});
