import { describe, expect, it } from 'vitest';
import type { CampThreadRow, ThreadStatus } from '@spark-outpost/contracts';
import { toggledStatuses } from './all-threads-filter.ts';
import {
  campThreadGroups,
  countBy,
  chatCountText,
  threadModelText,
  lookoutSummary,
} from './all-threads-model.ts';
import { allThreadsPath } from './use-all-threads.ts';

const CAMP = '00000000-0000-4000-8000-0000000000aa';

function row(id: string, status: ThreadStatus): CampThreadRow {
  return {
    id: `00000000-0000-4000-8000-00000000000${id}`,
    title: `Thread ${id}`,
    camp: { id: CAMP, name: 'shop' },
    status,
    branch: null,
    pullRequest: null,
    provider: null,
    model: null,
    ranModel: null,
    startedBy: null,
    updatedAt: '2026-12-11T00:00:00.000Z',
  };
}

describe('Lookout', () => {
  it('names a chat on the agent default the way the chat chip does', () => {
    const named = (provider: string, model: string | null) =>
      model === null || model === 'default' ? 'Default model' : `${provider}:${model}`;
    const shop = { provider: 'claude', model: 'default', ranModel: 'claude-opus-5-5' };
    expect(threadModelText(shop, named)).toBe('Default · claude:claude-opus-5-5');
    expect(threadModelText({ ...shop, model: null }, named)).toBe(
      'Default · claude:claude-opus-5-5',
    );
    expect(threadModelText({ ...shop, ranModel: null }, named)).toBe('Default');
    expect(threadModelText({ ...shop, model: null, ranModel: null }, named)).toBe('Default');
    expect(threadModelText({ ...shop, model: 'sonnet' }, named)).toBe('claude:sonnet');
    expect(threadModelText({ ...shop, provider: null }, named)).toBe('—');
  });

  it('groups rows in the shared status order and leaves out empty groups', () => {
    const groups = campThreadGroups([row('1', 'done'), row('2', 'needs_you'), row('3', 'done')]);
    expect(groups.map((group) => [group.label, group.rows.length])).toEqual([
      ['Needs you', 1],
      ['Done', 2],
    ]);
  });

  it('counts rows by a key', () => {
    const counts = countBy([row('1', 'held'), row('2', 'held')], (thread) => thread.status);
    expect(counts.get('held')).toBe(2);
    expect(chatCountText(1)).toBe('1 chat');
    expect(chatCountText(3)).toBe('3 chats');
  });

  it('asks the server for the chosen camp and statuses in a stable order', () => {
    expect(allThreadsPath(null, [])).toBe('/threads');
    expect(allThreadsPath(CAMP, ['done', 'needs_you'])).toBe(
      `/threads?status=needs_you%2Cdone&camp=${CAMP}`,
    );
  });

  it('turns a status filter on and off', () => {
    expect(toggledStatuses([], 'held')).toEqual(['held']);
    expect(toggledStatuses(['held', 'done'], 'held')).toEqual(['done']);
  });
});

it('summarizes open work without double-counting completed chats', () => {
  expect(lookoutSummary(new Map([['done', 2]]))).toBe('All quiet.');
  expect(
    lookoutSummary(
      new Map([
        ['needs_you', 1],
        ['held', 3],
      ]),
    ),
  ).toBe('1 needs you · 3 held');
  expect(
    lookoutSummary(
      new Map([
        ['needs_you', 3],
        ['working', 2],
        ['ready_for_review', 1],
      ]),
    ),
  ).toBe('3 need you · 2 working · 1 ready for review');
});
