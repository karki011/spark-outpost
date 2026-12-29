import { describe, expect, it } from 'vitest';
import type { ConversationDetail } from '@spark-outpost/contracts';
import { threadRow } from '../threads/thread-row-fixture.ts';
import {
  bandThreads,
  mayHaveThreads,
  needsCount,
  needsNamed,
  threadAction,
  threadsGoingText,
  threadsText,
} from './band-threads.ts';

const row = (id: string, title: string, status: Parameters<typeof threadRow>[0]['status']) =>
  threadRow({ id, title, status, position: Number(id) });

describe('the threads the band lists', () => {
  it('keeps needs you, working and held, most urgent first, and counts the ready ones', () => {
    const threads = bandThreads([
      row('1', 'Docs', 'working'),
      row('2', 'Old page', 'done'),
      row('3', 'Refund', 'held'),
      row('4', 'Orders page', 'needs_you'),
      row('5', 'API', 'ready_for_review'),
      row('6', 'Search', 'ready_for_review'),
    ]);
    expect(threads.live.map((thread) => thread.title)).toEqual(['Orders page', 'Docs', 'Refund']);
    expect(threads.ready).toBe(2);
  });

  it('has nothing to list before the rows load', () => {
    expect(bandThreads(undefined)).toEqual({ live: [], ready: 0 });
  });

  it('names the one thread that needs you and counts several', () => {
    const one = [row('1', 'Orders page', 'needs_you'), row('2', 'Docs', 'working')];
    expect(needsNamed(one)).toBe('Orders page needs you');
    expect(needsCount(one)).toBe('1 needs you');
    const two = [...one, row('3', 'Refund', 'needs_you')];
    expect(needsNamed(two)).toBe('2 need you');
    expect(needsNamed([row('2', 'Docs', 'working')])).toBeNull();
  });

  it('words the count and the button', () => {
    expect(threadsText(1)).toBe('1 thread');
    expect(threadsGoingText(3)).toBe('3 threads going');
    expect(threadAction('needs_you')).toBe('Answer');
    expect(threadAction('held')).toBe('Open');
  });

  it('asks for threads only in a chat that started some', () => {
    const chat = (fields: object) =>
      ({ conversation: { id: 'c' }, ...fields }) as unknown as ConversationDetail;
    expect(mayHaveThreads(chat({}))).toBe(false);
    expect(mayHaveThreads(chat({ threadStarts: [{}] }))).toBe(true);
    expect(mayHaveThreads(chat({ conversation: { id: 'c', threadCount: 2 } }))).toBe(true);
  });
});
