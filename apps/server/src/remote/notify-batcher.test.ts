import { describe, expect, it } from 'vitest';
import { NotifyBatcher } from './notify-batcher.ts';

describe('NotifyBatcher', () => {
  function fakeTimers() {
    const pending = new Map<number, () => void>();
    let next = 0;
    return {
      pending,
      timers: {
        set: (run: () => void) => {
          next += 1;
          pending.set(next, run);
          return next;
        },
        clear: (handle: unknown) => {
          pending.delete(handle as number);
        },
      },
    };
  }

  it('collects everything for a chat until its one timer fires', () => {
    const flushed: [string, string[]][] = [];
    const { pending, timers } = fakeTimers();
    const batcher = new NotifyBatcher<string>(
      1000,
      (key, items) => flushed.push([key, items]),
      timers,
    );
    batcher.add('chat-a', 'one');
    batcher.add('chat-a', 'two');
    batcher.add('chat-b', 'other');

    expect(pending.size).toBe(2);
    expect(flushed).toEqual([]);
    [...pending.values()][0]!();
    expect(flushed).toEqual([['chat-a', ['one', 'two']]]);

    batcher.add('chat-a', 'three');
    batcher.releaseAll();
    expect(flushed.slice(1)).toEqual([
      ['chat-b', ['other']],
      ['chat-a', ['three']],
    ]);
    expect(pending.size).toBe(0);
  });
});
