import { describe, expect, it } from 'vitest';
import {
  THREAD_GROUP_ORDER,
  THREAD_STATUS_WORDS,
  threadStatus,
  type ThreadFacts,
} from './thread-status.ts';

const FINISHED: ThreadFacts = {
  started: true,
  archived: false,
  needsInput: false,
  runStatus: 'succeeded',
  taskQueued: false,
  pullRequest: null,
  keptChanges: false,
};

function statusOf(facts: Partial<ThreadFacts>) {
  return threadStatus({ ...FINISHED, ...facts });
}

describe('thread status', () => {
  it('is Held until the thread starts', () => {
    expect(statusOf({ started: false, runStatus: null })).toBe('held');
  });

  it('is Needs you for a waiting card or question', () => {
    expect(statusOf({ needsInput: true, runStatus: 'running' })).toBe('needs_you');
    expect(statusOf({ runStatus: 'awaiting_approval' })).toBe('needs_you');
  });

  it('is Needs you when the last turn failed, was stopped or has an unknown outcome', () => {
    expect(statusOf({ runStatus: 'failed' })).toBe('needs_you');
    expect(statusOf({ runStatus: 'cancelled' })).toBe('needs_you');
    expect(statusOf({ runStatus: 'outcome_unknown' })).toBe('needs_you');
  });

  it('is Working while a turn runs or is queued, or its task is queued', () => {
    expect(statusOf({ runStatus: 'running' })).toBe('working');
    expect(statusOf({ runStatus: 'queued' })).toBe('working');
    expect(statusOf({ runStatus: null, taskQueued: true })).toBe('working');
    expect(statusOf({ taskQueued: true, pullRequest: 'open' })).toBe('working');
  });

  it('is Ready for review after a good turn with an open pull request or kept changes', () => {
    expect(statusOf({ pullRequest: 'open' })).toBe('ready_for_review');
    expect(statusOf({ keptChanges: true })).toBe('ready_for_review');
  });

  it('is Ready for review when the thread asked for a review, until its pull request closes', () => {
    expect(statusOf({ reviewRequested: true })).toBe('ready_for_review');
    expect(statusOf({ reviewRequested: true, pullRequest: 'merged' })).toBe('done');
    expect(statusOf({ reviewRequested: true, runStatus: 'running' })).toBe('working');
    expect(statusOf({ reviewRequested: true, blocked: true })).toBe('needs_you');
    expect(statusOf({ reviewRequested: true, archived: true })).toBe('done');
  });

  it('is Done when the pull request is merged or closed, or nothing is left to review', () => {
    expect(statusOf({ pullRequest: 'merged', keptChanges: true })).toBe('done');
    expect(statusOf({ pullRequest: 'closed', keptChanges: true })).toBe('done');
    expect(statusOf({})).toBe('done');
    expect(statusOf({ runStatus: null })).toBe('done');
  });

  it('is Done for an archived thread that would otherwise wait for review', () => {
    expect(statusOf({ archived: true, pullRequest: 'open' })).toBe('done');
    expect(statusOf({ archived: true, keptChanges: true })).toBe('done');
  });

  it('is Needs you when its report says it is blocked, unless it is working or archived', () => {
    expect(statusOf({ blocked: true })).toBe('needs_you');
    expect(statusOf({ blocked: true, keptChanges: true })).toBe('needs_you');
    expect(statusOf({ blocked: true, runStatus: 'running' })).toBe('working');
    expect(statusOf({ blocked: true, archived: true })).toBe('done');
  });

  it('takes the first match: Held, then Needs you, then Working', () => {
    expect(statusOf({ started: false, needsInput: true, runStatus: 'failed' })).toBe('held');
    expect(statusOf({ started: false, archived: true })).toBe('held');
    expect(statusOf({ runStatus: 'failed', taskQueued: true, pullRequest: 'open' })).toBe(
      'needs_you',
    );
    expect(statusOf({ archived: true, runStatus: 'failed' })).toBe('needs_you');
    expect(statusOf({ archived: true, runStatus: 'running' })).toBe('working');
  });

  it('groups the Threads tab with what needs the user first and Done last', () => {
    expect(THREAD_GROUP_ORDER.map((status) => THREAD_STATUS_WORDS[status])).toEqual([
      'Needs you',
      'Ready for review',
      'Working',
      'Held',
      'Done',
    ]);
  });
});
