import { describe, expect, it } from 'vitest';
import {
  TURN_FACTS,
  busyButtonTitle,
  busyHint,
  busyPlaceholder,
  busyWait,
  choiceNote,
  choiceTitle,
  type BusyFacts,
} from './busy-wording.ts';

const turn: BusyFacts = { ...TURN_FACTS, agent: 'Claude' };
const agents: BusyFacts = { ...turn, wait: busyWait([], 2, null) };
const oneAgent: BusyFacts = { ...turn, wait: busyWait([], 1, null) };
const slowpoke: BusyFacts = { ...turn, wait: busyWait(['Slowpoke'], 0, null) };
const pair: BusyFacts = { ...turn, wait: busyWait(['Slowpoke', 'Ada'], 0, null) };

describe('what the agent is waiting on', () => {
  it('puts a working Spark ahead of sub-agents, and a plain turn last', () => {
    expect(busyWait(['Slowpoke'], 2, null)).toEqual({ kind: 'sparks', names: ['Slowpoke'] });
    expect(busyWait([], 2, null)).toEqual({ kind: 'agents', count: 2, background: null });
    expect(busyWait([], 0, null)).toEqual({ kind: 'turn' });
  });
});

describe('the busy hint names both keys and why', () => {
  it('names both keys during a plain turn, following the setting and the platform', () => {
    expect(busyHint('queue', true, turn)).toBe('Enter to queue · ⌘Enter to send now');
    expect(busyHint('now', true, turn)).toBe('Enter to send now · ⌘Enter to queue');
    expect(busyHint('queue', false, turn)).toBe('Enter to queue · Ctrl+Enter to send now');
  });

  it('says the agent waits on sub-agents, so Enter reaches it now', () => {
    expect(busyHint('now', true, agents)).toBe(
      'Claude is waiting on 2 sub-agents · Enter to send to Claude now · ⌘Enter to queue',
    );
    expect(busyHint('now', false, oneAgent)).toBe(
      'Claude is waiting on 1 sub-agent · Enter to send to Claude now · Ctrl+Enter to queue',
    );
  });

  it('says the agent waits on a Spark, which is who reads a message sent now', () => {
    expect(busyHint('queue', true, slowpoke)).toBe(
      'Claude is waiting on Slowpoke · Enter to queue for Claude · ⌘Enter to send to Slowpoke now',
    );
    expect(busyHint('now', true, slowpoke)).toBe(
      'Claude is waiting on Slowpoke · Enter to send to Slowpoke now · ⌘Enter to queue for Claude',
    );
    expect(busyHint('queue', true, pair)).toBe(
      'Claude is waiting on Slowpoke and Ada · Enter to queue for Claude · ⌘Enter to send to a running Spark now',
    );
  });
});

describe('the notes under Queue and Send now', () => {
  it('keeps the plain notes during a turn with nothing queued', () => {
    expect(choiceNote('queue', turn)).toBe('Sends when this turn ends');
    expect(choiceNote('now', turn)).toBe('Steers or interrupts the turn');
  });

  it('says Send now goes ahead of what is already queued', () => {
    expect(choiceNote('now', { ...turn, queued: 1 })).toBe(
      'Steers or interrupts the turn · goes ahead of 1 queued message',
    );
    expect(choiceNote('now', { ...slowpoke, queued: 2 })).toBe(
      'Slowpoke reads it at its next step · goes ahead of 2 queued messages',
    );
    expect(choiceNote('queue', { ...turn, queued: 2 })).toBe('Sends when this turn ends');
  });

  it('says who reads each choice while the agent waits', () => {
    expect(choiceNote('now', agents)).toBe('Reaches Claude while it waits, or joins the queue');
    expect(choiceNote('queue', agents)).toBe(
      'Reaches Claude in order while it waits, or when this turn ends',
    );
    expect(choiceNote('queue', slowpoke)).toBe('Sends to Claude when this turn ends');
    expect(choiceNote('now', pair)).toBe('A running Spark reads it at its next step');
  });
});

describe('the titles on the send button and its choices', () => {
  it('labels each choice with its note and key, keeping names capitalised', () => {
    expect(choiceTitle('queue', 'queue', true)).toBe('Queue: sends when this turn ends (Enter)');
    expect(choiceTitle('now', 'queue', true)).toBe(
      'Send now: steers or interrupts the turn (⌘Enter)',
    );
    expect(choiceTitle('now', 'queue', true, slowpoke)).toBe(
      'Send now: Slowpoke reads it at its next step (⌘Enter)',
    );
    expect(choiceTitle('now', 'now', true, pair)).toBe(
      'Send now: a running Spark reads it at its next step (Enter)',
    );
  });

  it('names the other key in the send button tooltip', () => {
    expect(busyButtonTitle('queue', true)).toBe(
      'Queue: sends when this turn ends (Enter) · ⌘Enter to send now',
    );
    expect(busyButtonTitle('now', false, { ...turn, queued: 3 })).toBe(
      'Send now: steers or interrupts the turn · goes ahead of 3 queued messages (Enter) · Ctrl+Enter to queue',
    );
    expect(busyButtonTitle('queue', true, slowpoke)).toBe(
      'Queue: sends to Claude when this turn ends (Enter) · ⌘Enter to send to Slowpoke now',
    );
  });
});

describe('the placeholder while a turn runs', () => {
  it('says where a message goes and, while it waits, on whom', () => {
    expect(busyPlaceholder('queue', turn)).toBe('Queue a message for when this turn ends');
    expect(busyPlaceholder('now', turn)).toBe('Send a message to the running turn');
    expect(busyPlaceholder('now', agents)).toBe('Send a message to Claude while it waits');
    expect(busyPlaceholder('queue', slowpoke)).toBe(
      'Queue a message for Claude, waiting on Slowpoke',
    );
    expect(busyPlaceholder('now', slowpoke)).toBe('Send a message to Slowpoke');
    expect(busyPlaceholder('now', pair)).toBe('Send a message to a running Spark');
  });
});
