import { describe, expect, it } from 'vitest';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { sparkView, uuid, work } from '../sparks-page/spark-test-support.ts';
import { assistantStatusLine } from './AssistantCard.tsx';
import { homeChecks } from './checks-model.ts';
import type { RunItem } from './home-model.ts';
import { workingNow } from './working-now-model.ts';

function running(n: number, title: string, extra: Partial<ConversationSummary> = {}): RunItem {
  const chat = { id: uuid(2000 + n), title, projectIds: [], teammate: null, ...extra };
  return { chat: chat as ConversationSummary, step: '', provider: null, percent: null };
}

const camp = () => 'spark-outpost';

describe('workingNow', () => {
  it('lists each place a Spark works, then running chats with no Spark', () => {
    const atlas = sparkView('Atlas', {
      state: 'working',
      running: 2,
      workingIn: [work(1), work(2, { kind: 'job', conversationTitle: 'Billing export' })],
    });

    const rows = workingNow([atlas], [running(1, 'Chat 1'), running(9, 'Fix flaky spec')], camp);

    expect(rows.map((row) => [row.spark?.name ?? null, row.title, row.line])).toEqual([
      ['Atlas', 'Atlas · Chat 1', 'Chat · spark-outpost'],
      ['Atlas', 'Atlas · Billing export', '@ job · spark-outpost'],
      [null, 'Fix flaky spec', 'Chat · spark-outpost · No Spark'],
    ]);
  });

  it('keeps a chat whose only Spark work is a handed-off job in the list once, as the job', () => {
    const wren = sparkView('Wren', { running: 1, workingIn: [work(3, { kind: 'job' })] });

    const rows = workingNow([wren], [running(3, 'Chat 3')], camp);

    expect(rows.map((row) => row.title)).toEqual(['Wren · Chat 3', 'Chat 3']);
  });

  it('leaves out a running chat that is linked to a Spark', () => {
    const pip = sparkView('Pip');
    const linked = running(4, 'Linked', {
      teammate: { id: pip.id, name: 'Pip', role: '', face: pip.face },
    });

    expect(workingNow([pip], [linked], camp)).toEqual([]);
  });
});

describe('homeChecks', () => {
  const schedule = { enabled: true } as never;
  const check = (workflowId: string) => ({ workflowId, name: workflowId, schedule, quiet: true });
  const step = (sparkId: string | null) => ({ stepId: 'look', sparkId, workflowId: null });

  it('gives a one-step scheduled workflow to its Spark and skips the rest', () => {
    const juniper = sparkView('Juniper');
    const workflows = [
      { id: 'pulls', stages: [[step(juniper.id)]] },
      { id: 'two-steps', stages: [[step(juniper.id)], [step(juniper.id)]] },
      { id: 'gone', stages: [[step(uuid(999))]] },
    ];

    const rows = homeChecks(
      workflows.map((workflow) => check(workflow.id)),
      workflows,
      [juniper],
    );

    expect(rows.map((row) => [row.spark.name, row.check.workflowId])).toEqual([
      ['Juniper', 'pulls'],
    ]);
  });
});

describe('assistantStatusLine', () => {
  it('states the counts as plain facts', () => {
    expect(assistantStatusLine({ needsYou: 0, working: 0 })).toBe(
      'Nothing needs you and nothing is running.',
    );
    expect(assistantStatusLine({ needsYou: 2, working: 1 })).toBe(
      '2 items need you; 1 job is running.',
    );
    expect(assistantStatusLine({ needsYou: 1, working: 0 })).toBe(
      '1 item needs you; nothing is running.',
    );
  });
});
