import { describe, expect, it } from 'vitest';
import type { ConversationDetail, RailFlag, TaskRun } from '@spark-outpost/contracts';
import { outsidePaths } from './OutsideChanges.tsx';

const RUN = '0190d7a0-0000-7000-8000-000000000001';
const OTHER_RUN = '0190d7a0-0000-7000-8000-000000000002';

function flag(fields: Partial<RailFlag> = {}): RailFlag {
  return {
    id: '0190d7a0-0000-7000-8000-0000000000aa',
    runId: RUN,
    turnRunId: RUN,
    rail: 'outside_write',
    title: 'Claude wrote outside the camp folders',
    paths: ['~/camp/.claude/worktrees/one/app.go'],
    inside: false,
    originals: [],
    status: 'open',
    createdAt: '2026-12-14T10:00:00.000Z',
    ...fields,
  };
}

function detail(flags: RailFlag[]): ConversationDetail {
  return { railFlags: flags } as ConversationDetail;
}

const runs = [{ id: RUN }] as TaskRun[];

describe('what a task changed outside the folders Spark counts', () => {
  it('lists the paths Spark saw written and deleted', () => {
    const paths = outsidePaths(
      detail([
        flag(),
        flag({
          id: '0190d7a0-0000-7000-8000-0000000000ab',
          rail: 'outside_delete',
          paths: ['~/camp/.claude/worktrees/one/old.go'],
        }),
      ]),
      runs,
    );
    expect(paths).toEqual([
      '~/camp/.claude/worktrees/one/app.go',
      '~/camp/.claude/worktrees/one/old.go',
    ]);
  });

  it('leaves out other rails, reverted writes and other tasks’ runs', () => {
    const paths = outsidePaths(
      detail([
        flag({ rail: 'sent_out', paths: ['to example.com'] }),
        flag({ status: 'reverted', paths: ['~/camp/.claude/worktrees/one/undone.go'] }),
        flag({ runId: OTHER_RUN, turnRunId: OTHER_RUN, paths: ['~/elsewhere/other.go'] }),
      ]),
      runs,
    );
    expect(paths).toEqual([]);
  });

  it('keeps a dismissed write, because it still happened', () => {
    expect(outsidePaths(detail([flag({ status: 'dismissed' })]), runs)).toEqual([
      '~/camp/.claude/worktrees/one/app.go',
    ]);
  });

  it('says nothing before the chat has loaded', () => {
    expect(outsidePaths(undefined, runs)).toEqual([]);
  });
});
