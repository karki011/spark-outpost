import { describe, expect, it } from 'vitest';
import { openingThenChats } from './chat-list.ts';

describe('the cloud chat list', () => {
  it('still names a start that finished saving while the chats were being read', async () => {
    const opening = new Set(['start-1']);
    const list = await openingThenChats(
      () => [...opening],
      async () => {
        opening.delete('start-1');
        return [];
      },
    );
    expect(list).toEqual({ chats: [], opening: ['start-1'] });
  });
});
