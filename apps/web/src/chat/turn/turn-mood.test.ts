import { describe, expect, it } from 'vitest';
import type { Run } from '@spark-outpost/contracts';
import { turnMood } from './turn-mood.ts';

const run = { status: 'running', error: null } as Run;
const facts = { run, live: 'running', waiting: false, waitingText: null, before: null } as const;

describe('turnMood', () => {
  it('says what the working line says before the first output', () => {
    expect(turnMood({ ...facts, before: 'starting' })).toBe('starting');
    expect(turnMood({ ...facts, before: 'waiting for Claude' })).toBe('waiting for Claude');
    expect(turnMood(facts)).toBe('working');
  });

  it('puts a card for the user and a wait on sub-agents first', () => {
    expect(turnMood({ ...facts, waiting: true, before: 'starting' })).toBe('waiting for you');
    expect(turnMood({ ...facts, waitingText: 'waiting on 2 agents', before: 'starting' })).toBe(
      'waiting on 2 agents',
    );
  });

  it('keeps the finished word once the run has ended', () => {
    const ended = { ...run, status: 'succeeded' } as Run;
    expect(turnMood({ ...facts, run: ended, live: 'succeeded', before: 'starting' })).toBe('done');
  });
});
