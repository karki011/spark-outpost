import { describe, expect, it } from 'vitest';
import { sparkRunStatus } from './spark-run-status.ts';
import type { SubChatFacts } from './sub-chat-status.ts';

const base: SubChatFacts = {
  started: true,
  archived: false,
  needsInput: false,
  runStatus: 'succeeded',
  taskQueued: false,
  pullRequest: null,
  keptChanges: false,
};

describe('sparkRunStatus', () => {
  it.each([
    [{ runStatus: 'awaiting_approval' }, 'needs_you'],
    [{ runStatus: 'running', needsInput: true }, 'needs_you'],
    [{ runStatus: 'failed', needsInput: true }, 'needs_you'],
    [{ runStatus: 'running' }, 'working'],
    [{ runStatus: 'queued' }, 'queued'],
    [{ runStatus: null, taskQueued: true }, 'queued'],
    [{ runStatus: 'succeeded', taskQueued: true }, 'queued'],
    [{ started: false, runStatus: null }, 'held'],
    [{ pullRequest: 'open' }, 'ready_for_review'],
    [{ keptChanges: true }, 'ready_for_review'],
    [{ keptChanges: true, archived: true }, 'done'],
    [{ pullRequest: 'merged' }, 'done'],
    [{ runStatus: 'failed' }, 'failed'],
    [{ runStatus: 'outcome_unknown' }, 'failed'],
    [{ runStatus: 'failed', archived: true }, 'failed'],
    [{ runStatus: 'cancelled' }, 'stopped'],
  ] as const)('maps %o to %s', (facts, word) => {
    expect(sparkRunStatus({ ...base, ...facts })).toBe(word);
  });
});
