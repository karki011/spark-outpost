import { describe, expect, it } from 'vitest';
import {
  THREAD_GROUP_ORDER,
  THREAD_STATUS_WORDS,
  byThreadUrgency,
  leadStatus,
  liveThreadCounts,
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
  it('is Done once settled, whatever its last turn, checks or queue say', () => {
    expect(statusOf({ settled: true, started: false, runStatus: null })).toBe('done');
    expect(statusOf({ settled: true, runStatus: 'running' })).toBe('done');
    expect(statusOf({ settled: true, runStatus: 'cancelled' })).toBe('done');
    expect(statusOf({ settled: true, blocked: true, taskQueued: true })).toBe('done');
    expect(statusOf({ settled: true, pullRequest: 'open' })).toBe('done');
  });

  it('is Held while a thread that has not started is idle', () => {
    expect(statusOf({ started: false, runStatus: null })).toBe('held');
    expect(statusOf({ started: false, runStatus: 'succeeded' })).toBe('held');
    expect(statusOf({ started: false, runStatus: 'failed' })).toBe('held');
    expect(statusOf({ started: false, runStatus: 'cancelled' })).toBe('held');
    expect(statusOf({ started: false, runStatus: null, taskQueued: true })).toBe('held');
  });

  it('is Working while a turn runs in a thread that still waits to start', () => {
    expect(statusOf({ started: false, runStatus: 'running' })).toBe('working');
    expect(statusOf({ started: false, runStatus: 'queued' })).toBe('working');
  });

  it('is Needs you when a thread that still waits to start asks the user', () => {
    expect(statusOf({ started: false, runStatus: 'awaiting_approval' })).toBe('needs_you');
    expect(statusOf({ started: false, needsInput: true, runStatus: 'running' })).toBe('needs_you');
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

  it('takes the first match: Needs you, then Working, with Held for one not started', () => {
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

describe('threads in order of urgency', () => {
  it('counts the live ones, needs you first, and leaves Done out', () => {
    expect(
      liveThreadCounts(['done', 'ready_for_review', 'working', 'needs_you', 'working', 'held']),
    ).toEqual([
      { status: 'needs_you', text: '1 needs you' },
      { status: 'working', text: '2 working' },
      { status: 'ready_for_review', text: '1 ready' },
      { status: 'held', text: '1 held' },
    ]);
  });

  it('says Done when every thread is, and nothing for no threads', () => {
    expect(liveThreadCounts(['done', 'done'])).toEqual([{ status: 'done', text: 'Done' }]);
    expect(liveThreadCounts([])).toEqual([]);
  });

  it('sorts by status, then by the order they were started in', () => {
    const rows = [
      { id: 'a', status: 'done', position: 0 },
      { id: 'b', status: 'working', position: 3 },
      { id: 'c', status: 'working', position: 1 },
      { id: 'd', status: 'needs_you', position: 2 },
    ] as const;
    expect(byThreadUrgency(rows).map((row) => row.id)).toEqual(['d', 'c', 'b', 'a']);
  });
});

describe('a chat with threads', () => {
  it('is Working while one of its threads works', () => {
    expect(leadStatus('done', { needsYou: 0, working: 2 })).toBe('working');
    expect(leadStatus('ready_for_review', { needsYou: 0, working: 1 })).toBe('working');
  });

  it('is Needs you while one of its threads waits for the user', () => {
    expect(leadStatus('done', { needsYou: 1, working: 3 })).toBe('needs_you');
    expect(leadStatus('working', { needsYou: 1, working: 0 })).toBe('needs_you');
  });

  it('keeps its own word while it runs or waits itself', () => {
    expect(leadStatus('working', { needsYou: 0, working: 0 })).toBe('working');
    expect(leadStatus('needs_you', { needsYou: 0, working: 2 })).toBe('needs_you');
  });

  it('goes back to its own word once every thread settles', () => {
    expect(leadStatus('done', { needsYou: 0, working: 0 })).toBe('done');
    expect(leadStatus('ready_for_review', { needsYou: 0, working: 0 })).toBe('ready_for_review');
    expect(leadStatus('held', { needsYou: 0, working: 0 })).toBe('held');
  });
});
