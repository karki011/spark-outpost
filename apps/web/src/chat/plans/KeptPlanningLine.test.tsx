// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import type { Approval } from '@spark-outpost/contracts';
import { ApprovalCard } from '../approvals/ApprovalCard.tsx';
import { approval as command } from '../approvals/test-approval.ts';
import { NO_PLAN_REVIEW, PlanReviewContext } from './plan-review.ts';

afterEach(cleanup);

const kept: Approval = {
  ...command,
  kind: 'other',
  title: 'Approve Plan',
  status: 'denied',
  decidedBy: 'user',
  decisionOptionId: 'reject',
  payload: { ...command.payload, command: null, plan: '# Add CSV export' },
  options: [
    { optionId: 'build', name: 'Yes, manually approve edits', kind: 'allow_once' },
    { optionId: 'reject', name: 'No, keep planning', kind: 'reject_once' },
  ],
};

function show(shown: Approval, revisedTurns: ReadonlySet<string> = new Set()) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <PlanReviewContext value={{ ...NO_PLAN_REVIEW, revisedTurns }}>
        <ApprovalCard approval={shown} provider="claude" repo={null} />
      </PlanReviewContext>
    </QueryClientProvider>,
  ).container;
}

describe('a plan the user sent back', () => {
  it('is one quiet row with no denied look', () => {
    const container = show(kept);
    const row = screen.getByRole('group', { name: 'Kept planning' });
    expect(within(row).getByRole('status').textContent).toBe('Kept planning');
    expect(row.querySelector('svg')).not.toBeNull();
    expect(container.querySelector('.appr.resolved')).toBeNull();
    expect(container.querySelector('.denied')).toBeNull();
    expect(row.textContent).not.toContain('Approve the plan?');
  });

  it('says the user asked for changes when their queued message ran next', () => {
    show(kept, new Set([kept.runId]));
    expect(
      screen.getByRole('group', { name: 'Kept planning · you asked for changes' }),
    ).toBeTruthy();
  });

  it('leaves an approved plan and a denied command on their cards', () => {
    const approved = show({ ...kept, status: 'allowed', decisionOptionId: 'build' });
    expect(approved.querySelector('.appr.resolved')?.textContent).toContain('Plan approved.');
    cleanup();
    const denied = show({ ...command, status: 'denied', decidedBy: 'user' });
    expect(denied.querySelector('.appr.resolved.denied')).not.toBeNull();
  });
});
