import { describe, expect, it } from 'vitest';
import type { SparkRun } from '@spark-outpost/contracts';
import { freshTarget, targetDropped, targetOfRun } from './targets.ts';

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

describe('freshTarget', () => {
  it('follows the same run when the list refreshes', () => {
    const opened = targetOfRun(run({}));
    const waiting = run({
      status: 'needs_you',
      waitingCard: { id: 'card-1', kind: 'execute', title: 'Run tests' },
    });
    const fresh = freshTarget(opened, [run({ id: 'run-2' }), waiting]);
    expect(fresh.status).toBe('needs_you');
    expect(fresh.run?.waitingCard?.title).toBe('Run tests');
  });

  it('keeps the tracking it was opened with while the list catches up', () => {
    const opened = { ...targetOfRun(run({})), workItemId: 'item-1', title: 'Login work' };
    const fresh = freshTarget(opened, [run({ status: 'done' })]);
    expect(fresh).toMatchObject({ workItemId: 'item-1', title: 'Login work', status: 'done' });
  });

  it('keeps what it had when the run is no longer listed', () => {
    const opened = targetOfRun(run({}));
    expect(freshTarget(opened, [run({ id: 'other', conversationId: 'chat-2' })])).toBe(opened);
  });

  it('calls a run dropped only when the loaded list lacks it', () => {
    const opened = targetOfRun(run({}));
    expect(targetDropped(opened, undefined)).toBe(false);
    expect(targetDropped(opened, [run({})])).toBe(false);
    expect(targetDropped(opened, [run({ id: 'other' })])).toBe(true);
    expect(targetDropped({ ...opened, workItemId: 'item-1' }, [])).toBe(false);
  });
});
