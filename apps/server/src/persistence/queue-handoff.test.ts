import { describe, expect, it } from 'vitest';
import { threadWordsToHand, type WaitingInQueue } from './queue-handoff.ts';

const report = (id: string, fromChat = 'thread-a'): WaitingInQueue => ({
  id,
  usersOwn: false,
  fromChat,
  ownThreadWord: true,
});
const other = (id: string, fromChat: string | null = null): WaitingInQueue => ({
  id,
  usersOwn: false,
  fromChat,
  ownThreadWord: false,
});
const typed = (id: string): WaitingInQueue => ({
  id,
  usersOwn: true,
  fromChat: null,
  ownThreadWord: false,
});

describe('which queued messages from its own threads a running turn takes', () => {
  it('takes reports, replies and messages from its own threads in queue order', () => {
    expect(threadWordsToHand([report('r1'), report('r2', 'thread-b')])).toEqual(['r1', 'r2']);
  });

  it('takes none that wait behind something of the user’s', () => {
    expect(threadWordsToHand([report('r1'), typed('t'), report('r2')])).toEqual(['r1']);
    expect(threadWordsToHand([typed('t'), report('r1')])).toEqual([]);
  });

  it('leaves a wrap-up and other chats’ messages queued and passes over them', () => {
    const queue = [other('wrap-up'), other('unrelated', 'chat-x'), report('r1')];
    expect(threadWordsToHand(queue)).toEqual(['r1']);
  });

  it('keeps a thread’s report behind that thread’s earlier message that stays queued', () => {
    const queue = [other('question', 'thread-a'), report('r1'), report('r2', 'thread-b')];
    expect(threadWordsToHand(queue)).toEqual(['r2']);
  });

  it('takes what is ahead of the user’s own, also when that is paused or a command', () => {
    const queue = [report('m1'), report('m2', 'thread-b'), typed('paused'), report('m3')];
    expect(threadWordsToHand(queue)).toEqual(['m1', 'm2']);
    expect(threadWordsToHand([])).toEqual([]);
  });

  it('keeps one thread’s messages in the order it sent them when the first is skipped', () => {
    const queue = [report('m1'), report('m2'), other('wrap-up'), report('m3', 'thread-b')];
    expect(threadWordsToHand(queue, ['m1'])).toEqual(['m3']);
    expect(threadWordsToHand(queue, ['m3'])).toEqual(['m1', 'm2']);
  });

  it('does not take again what the turn already handed back, nor what follows it from that thread', () => {
    const queue = [report('r1'), report('r2'), report('r3', 'thread-b')];
    expect(threadWordsToHand(queue, ['r1'])).toEqual(['r3']);
  });
});
