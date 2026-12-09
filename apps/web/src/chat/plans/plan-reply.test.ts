import { describe, expect, it } from 'vitest';
import type { Approval } from '@spark-outpost/contracts';
import { approval as command } from '../approvals/test-approval.ts';
import { asksForChanges, planAwaitingReply } from './plan-reply.ts';

const plan: Approval = {
  ...command,
  id: '7f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d',
  kind: 'other',
  title: 'Approve Plan',
  payload: { ...command.payload, command: null, plan: '# Add CSV export' },
  options: [
    { optionId: 'auto', name: 'Yes, and use auto mode', kind: 'allow_always' },
    { optionId: 'build', name: 'Yes, manually approve edits', kind: 'allow_once' },
    { optionId: 'reject', name: 'No, keep planning', kind: 'reject_once' },
  ],
};

const here = () => true;

describe('which card a typed message answers', () => {
  it('answers the waiting plan with its keep-planning option', () => {
    const reply = planAwaitingReply({
      firstWaitingId: plan.id,
      approvals: [command, plan],
      answersHere: here,
    });
    expect(reply).toEqual({ approval: plan, optionId: 'reject' });
  });

  it('answers nothing when no card waits', () => {
    expect(
      planAwaitingReply({ firstWaitingId: null, approvals: [plan], answersHere: here }),
    ).toBeNull();
  });

  it('answers nothing when another card is the one waiting, even with a plan behind it', () => {
    expect(
      planAwaitingReply({
        firstWaitingId: command.id,
        approvals: [command, plan],
        answersHere: here,
      }),
    ).toBeNull();
  });

  it('answers only the first of two waiting plans', () => {
    const later = { ...plan, id: '8f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d' };
    const reply = planAwaitingReply({
      firstWaitingId: plan.id,
      approvals: [later, plan],
      answersHere: here,
    });
    expect(reply?.approval.id).toBe(plan.id);
  });

  it('answers nothing once the plan was answered', () => {
    for (const status of ['allowed', 'denied', 'expired'] as const) {
      expect(
        planAwaitingReply({
          firstWaitingId: plan.id,
          approvals: [{ ...plan, status }],
          answersHere: here,
        }),
      ).toBeNull();
    }
  });

  it('never picks an option that approves', () => {
    const approveOnly = { ...plan, options: plan.options.filter((o) => o.kind !== 'reject_once') };
    expect(
      planAwaitingReply({ firstWaitingId: plan.id, approvals: [approveOnly], answersHere: here }),
    ).toBeNull();
  });

  it('answers nothing on a device that may not answer the card', () => {
    expect(
      planAwaitingReply({ firstWaitingId: plan.id, approvals: [plan], answersHere: () => false }),
    ).toBeNull();
  });
});

describe('which typed text asks for changes', () => {
  it('takes a message and leaves commands and empty text alone', () => {
    expect(asksForChanges('Use tabs instead')).toBe(true);
    expect(asksForChanges('  /model sonnet')).toBe(false);
    expect(asksForChanges('/plan')).toBe(false);
    expect(asksForChanges('   ')).toBe(false);
  });
});
