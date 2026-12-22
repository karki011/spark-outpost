import { describe, expect, it } from 'vitest';
import { sparkActionSchema, sparkActionQuestion } from './spark-actions.ts';
import { threadActionAuditFacts } from './start-threads-action.ts';
import { SETTLE_REASON_MAX, settleHint, settleThreadActionSchema } from './thread-settle.ts';

const ACTION = {
  action: 'settle_thread' as const,
  parent: { id: '00000000-0000-4000-8000-000000000001', title: 'Orders refactor' },
  thread: { id: '00000000-0000-4000-8000-000000000002', title: 'Order emails' },
  reason: 'You asked to leave emails out.',
};

describe('settling a thread', () => {
  it('is a Spark action that needs a short reason', () => {
    expect(sparkActionSchema.parse(ACTION)).toEqual(ACTION);
    expect(settleThreadActionSchema.safeParse({ ...ACTION, reason: ' ' }).success).toBe(false);
    const long = 'x'.repeat(SETTLE_REASON_MAX + 1);
    expect(settleThreadActionSchema.safeParse({ ...ACTION, reason: long }).success).toBe(false);
  });

  it('asks by the thread’s name and audits both chats without the reason', () => {
    expect(sparkActionQuestion(ACTION)).toBe('Settle “Order emails”?');
    expect(threadActionAuditFacts(ACTION)).toEqual({
      action: 'settle_thread',
      parent: ACTION.parent,
      thread: ACTION.thread,
    });
  });

  it('says what stays and that a running turn stops', () => {
    expect(settleHint('ready_for_review', { number: 815, state: 'open' })).toBe(
      'Marks it done. It sends no more reports. Its branch and PR #815 stay as they are.',
    );
    expect(settleHint('working', null)).toBe(
      'Stops its turn, then marks it done. It sends no more reports. Its branch stays as it is.',
    );
    expect(settleHint('needs_you', null)).toMatch(
      /^Stops its turn if one is waiting for you, then marks it done\./,
    );
  });
});
