import { describe, expect, it } from 'vitest';
import type { Approval } from '@spark-outpost/contracts';
import { approval as command } from '../approvals/test-approval.ts';
import { asksForChanges, nextAsksForPlanChange, planAwaitingReply } from './plan-reply.ts';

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

describe('which queued message will ask for a change when the plan is ready', () => {
  const turnStartedAt = '2026-12-08T10:00:00.000Z';
  const typed = { content: 'Use tabs instead', createdAt: '2026-12-08T10:00:03.000Z' };
  const report = { ...typed, origin: 'workflow' as const };

  it('is the next one, typed during the planning turn', () => {
    expect(nextAsksForPlanChange({ phase: 'planning', turnStartedAt, queue: [typed] })).toBe(true);
    expect(
      nextAsksForPlanChange({ phase: 'planning', turnStartedAt, queue: [typed, report] }),
    ).toBe(true);
  });

  it('is none when the next one is not the user’s own typed message', () => {
    expect(
      nextAsksForPlanChange({ phase: 'planning', turnStartedAt, queue: [report, typed] }),
    ).toBe(false);
    const expanded = { ...typed, content: 'Review the changes in this chat.', fromCommand: true };
    expect(nextAsksForPlanChange({ phase: 'planning', turnStartedAt, queue: [expanded] })).toBe(
      false,
    );
    const command = { ...typed, content: '/compact' };
    expect(nextAsksForPlanChange({ phase: 'planning', turnStartedAt, queue: [command] })).toBe(
      false,
    );
    const earlier = { ...typed, createdAt: '2026-12-08T09:00:00.000Z' };
    expect(nextAsksForPlanChange({ phase: 'planning', turnStartedAt, queue: [earlier] })).toBe(
      false,
    );
  });

  it('is none outside planning', () => {
    expect(nextAsksForPlanChange({ phase: null, turnStartedAt, queue: [typed] })).toBe(false);
    expect(nextAsksForPlanChange({ phase: 'ready', turnStartedAt, queue: [typed] })).toBe(false);
    expect(nextAsksForPlanChange({ phase: 'planning', turnStartedAt: null, queue: [typed] })).toBe(
      false,
    );
    expect(nextAsksForPlanChange({ phase: 'planning', turnStartedAt, queue: [] })).toBe(false);
  });
});
