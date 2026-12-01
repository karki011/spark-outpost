import { describe, expect, it } from 'vitest';
import type { SparkRun, SparkRunBoardResponse } from '@spark-outpost/contracts';
import { freshTarget, targetOfRun } from './targets.ts';

function run(overrides: Partial<SparkRun>): SparkRun {
  return {
    id: 'run-1',
    conversationId: 'chat-1',
    chatTitle: 'Fix login',
    chatArchived: false,
    status: 'working',
    workItemId: null,
    tags: [],
    waitingCard: null,
    ...overrides,
  } as SparkRun;
}

function board(latest: SparkRun): SparkRunBoardResponse {
  return {
    columns: [],
    noWorkItem: [
      {
        conversationId: latest.conversationId,
        chatTitle: latest.chatTitle,
        chatArchived: false,
        status: latest.status,
        latestRun: latest,
        tags: [],
      },
    ],
    recentDays: 7,
  } as SparkRunBoardResponse;
}

describe('freshTarget', () => {
  it('follows the same run when the list refreshes', () => {
    const opened = targetOfRun(run({}));
    const waiting = run({
      status: 'needs_you',
      waitingCard: { id: 'card-1', kind: 'execute', title: 'Run tests' },
    });
    const fresh = freshTarget(opened, [run({ id: 'run-2' }), waiting], undefined);
    expect(fresh.status).toBe('needs_you');
    expect(fresh.run?.waitingCard?.title).toBe('Run tests');
  });

  it('keeps the tracking it was opened with while the list catches up', () => {
    const opened = { ...targetOfRun(run({})), workItemId: 'item-1', title: 'Login work' };
    const fresh = freshTarget(opened, [run({ status: 'done' })], undefined);
    expect(fresh).toMatchObject({ workItemId: 'item-1', title: 'Login work', status: 'done' });
  });

  it('follows the chat on the board', () => {
    const opened = targetOfRun(run({}));
    const fresh = freshTarget(opened, [], board(run({ status: 'failed' })));
    expect(fresh.status).toBe('failed');
  });

  it('keeps what it had when the run is no longer listed', () => {
    const opened = targetOfRun(run({}));
    expect(freshTarget(opened, [run({ id: 'other', conversationId: 'chat-2' })], undefined)).toBe(
      opened,
    );
  });
});
