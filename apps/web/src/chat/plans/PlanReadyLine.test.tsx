// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Approval, PlanOnCard } from '@spark-outpost/contracts';
import { approvalAnchor } from '../../crew/conversation-crew.ts';
import { ApprovalCard } from '../approvals/ApprovalCard.tsx';
import { approval, buttonNames } from '../approvals/test-approval.ts';
import { PlanCardsContext } from './CardPlan.tsx';
import { NO_PLAN_REVIEW, PlanReviewContext } from './plan-review.ts';
import { OpenPlanContext } from './PlanSavedLine.tsx';

afterEach(cleanup);

const DOCUMENT = '00000000-0000-4000-8000-000000000002';
const PLAN = '# Add CSV export\n\n1. Add the writer';

const planApproval: Approval = {
  ...approval,
  kind: 'other',
  title: 'Approve Plan',
  payload: { ...approval.payload, command: null, plan: PLAN },
  options: [
    { optionId: 'build', name: 'Yes, manually approve edits', kind: 'allow_once' },
    { optionId: 'reject', name: 'No, keep planning', kind: 'reject_once' },
  ],
};

interface Shown {
  openPlan?: ((documentId?: string, body?: string) => void) | null;
  cards?: PlanOnCard[];
  remote?: boolean;
  shown?: Approval;
}

function show({ openPlan = null, cards = [], remote = false, shown = planApproval }: Shown) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OpenPlanContext value={openPlan}>
        <PlanCardsContext value={cards}>
          <PlanReviewContext value={{ ...NO_PLAN_REVIEW, remote }}>
            <ApprovalCard approval={shown} provider="claude" agent="Bolt" repo={null} />
          </PlanReviewContext>
        </PlanCardsContext>
      </OpenPlanContext>
    </QueryClientProvider>,
  );
  return screen.getByRole('group');
}

describe('a plan that waits, in the chat', () => {
  it('is one Plan ready line with Review where the Plan tab can open', () => {
    const openPlan = vi.fn();
    const line = show({
      openPlan,
      cards: [{ approvalId: planApproval.id, documentId: DOCUMENT }],
    });
    expect(line.id).toBe(approvalAnchor(planApproval.id));
    expect(line.textContent).toContain('Plan ready · Add CSV export');
    expect(buttonNames(line)).toEqual(['Review']);
    expect(within(line).queryByRole('region', { name: 'Proposed plan' })).toBeNull();
    fireEvent.click(within(line).getByRole('button', { name: 'Review' }));
    expect(openPlan).toHaveBeenCalledWith(planApproval.id, PLAN);
  });

  it('opens the card’s own text before its saved version is known', () => {
    const openPlan = vi.fn();
    const line = show({ openPlan });
    fireEvent.click(within(line).getByRole('button', { name: 'Review' }));
    expect(openPlan).toHaveBeenCalledWith(planApproval.id, PLAN);
  });

  it('stays the full card with its answers when no Plan tab can open', () => {
    const card = show({});
    expect(card.id).toBe(approvalAnchor(planApproval.id));
    expect(within(card).getByRole('region', { name: 'Proposed plan' })).toBeTruthy();
    expect(buttonNames(card)).toEqual(['Yes, manually approve edits', 'No, keep planning']);
  });

  it('stays the full card on a paired device', () => {
    const card = show({ openPlan: vi.fn(), remote: true });
    expect(within(card).queryByRole('button', { name: 'Review' })).toBeNull();
    expect(within(card).getByRole('button', { name: 'No, keep planning' })).toBeTruthy();
  });

  it('leaves a card that is not a plan alone', () => {
    const card = show({ openPlan: vi.fn(), shown: approval });
    expect(buttonNames(card)).toEqual(['Yes', 'Always allow in this project', 'No', 'Details']);
  });

  it('shows the answered plan as the same resolved card', () => {
    const answered = { ...planApproval, status: 'allowed', decisionOptionId: 'build' } as Approval;
    const card = show({ openPlan: vi.fn(), shown: answered });
    expect(card.id).toBe(approvalAnchor(planApproval.id));
    expect(within(card).queryByRole('button', { name: 'Review' })).toBeNull();
    expect(within(card).getByRole('status')).toBeTruthy();
  });
});
