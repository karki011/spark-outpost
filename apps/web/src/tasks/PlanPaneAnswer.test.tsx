// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgreedPlans, Approval, PlanDocument, PlanPhase } from '@spark-outpost/contracts';
import { createApprovalsApi } from '../api/approvals.ts';
import { approval } from '../chat/approvals/test-approval.ts';
import { PlanCardsContext } from '../chat/plans/CardPlan.tsx';
import { PlanReviewContext } from '../chat/plans/plan-review.ts';
import { StatusContext } from '../chat/status/status-context.ts';
import { createStatusStore } from '../chat/status/status-store.ts';
import { PlanPane } from './PlanPane.tsx';
import { showPlan } from './plan-shown.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const approvalsApi = apiFor(LOCAL_CONNECTION, createApprovalsApi);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

let chats = 0;
let CHAT = '';

beforeEach(() => {
  chats += 1;
  CHAT = `answer-chat-${chats}`;
});

const proposed: PlanDocument = {
  id: '00000000-0000-4000-8000-000000000001',
  conversationId: '00000000-0000-4000-8000-0000000000aa',
  taskId: null,
  version: 1,
  status: 'proposed',
  source: 'claude_plan_mode',
  body: '# Add CSV export',
  sourceRunId: null,
  sourceMessageId: null,
  approvedAt: null,
  approvedBy: null,
  approvedOption: null,
  approvedCommit: null,
  createdAt: '2026-10-11T03:56:00.000Z',
};

const waiting: Approval = {
  ...approval,
  kind: 'other',
  title: 'Approve Plan',
  payload: { ...approval.payload, command: null, plan: proposed.body },
  options: [
    { optionId: 'auto', name: 'Yes, and use auto mode', kind: 'allow_always' },
    { optionId: 'build', name: 'Yes, manually approve edits', kind: 'allow_once' },
    { optionId: 'reject', name: 'No, keep planning', kind: 'reject_once' },
  ],
};

const ONE: AgreedPlans = { documents: [proposed], staleFiles: [] };
const NONE: AgreedPlans = { documents: [], staleFiles: [] };

interface Shown {
  plans?: AgreedPlans;
  phase?: PlanPhase | null;
  approvals?: Approval[];
  remote?: boolean;
}

function show({ plans = ONE, phase = 'ready', approvals = [waiting], remote = false }: Shown) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <PlanCardsContext value={[{ approvalId: waiting.id, documentId: proposed.id }]}>
        <PlanReviewContext value={{ phase, approvals, remote, panelTaken: false }}>
          <PlanPane conversationId={CHAT} plans={plans} />
        </PlanReviewContext>
      </PlanCardsContext>
    </QueryClientProvider>,
  );
}

describe('the Plan tab while a plan is written and waits', () => {
  it('says the agent is writing the plan before any draft exists', () => {
    show({ plans: NONE, phase: 'planning', approvals: [] });
    const pane = screen.getByRole('region', { name: 'Plan' });
    expect(pane.getAttribute('aria-busy')).toBe('true');
    expect(within(pane).getByRole('status').textContent).toBe('The agent is writing the plan');
    expect(screen.queryByText('No plan yet.')).toBeNull();
  });

  it('says a new plan is being written over the one agreed earlier', () => {
    const agreed = { ...proposed, status: 'approved' as const, approvedBy: 'user' as const };
    show({ plans: { documents: [agreed], staleFiles: [] }, phase: 'planning', approvals: [] });
    expect(screen.getByRole('region', { name: 'Agreed plan' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('The agent is writing a new plan');
  });

  it('answers the plan with the approval’s own options and then takes the buttons away', async () => {
    const decide = vi
      .spyOn(approvalsApi, 'decide')
      .mockResolvedValue({ ...waiting, status: 'allowed' });
    show({});
    const answers = screen.getByRole('group', { name: 'Answer the plan' });
    expect(within(answers).getByRole('button', { name: 'Yes, and use auto mode' })).toBeTruthy();
    fireEvent.click(within(answers).getByRole('button', { name: 'Yes, manually approve edits' }));
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: 'Answer the plan' })).toBeNull(),
    );
    expect(decide).toHaveBeenCalledWith(waiting.id, {
      optionId: 'build',
      scope: 'once',
      payloadHash: waiting.payloadHash,
    });
  });

  it('keeps planning with the approval’s reject option, and shows why an answer failed', async () => {
    const decide = vi.spyOn(approvalsApi, 'decide').mockRejectedValue(new Error('Too late'));
    show({});
    fireEvent.click(screen.getByRole('button', { name: 'No, keep planning' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Too late');
    expect(decide.mock.calls[0]?.[1].optionId).toBe('reject');
    expect(screen.getByRole('button', { name: 'No, keep planning' })).toBeTruthy();
  });

  it('says a typed message asks for changes only while this plan is the card that waits', () => {
    const hint = 'Or type what to change in the message box.';
    const store = createStatusStore();
    const summary = { action: 'plan to review', subject: null, code: false, full: 'A plan' };
    store.register({ id: waiting.id, order: '2', summary });
    const view = render(
      <StatusContext value={store}>
        <QueryClientProvider client={new QueryClient()}>
          <PlanCardsContext value={[{ approvalId: waiting.id, documentId: proposed.id }]}>
            <PlanReviewContext
              value={{ phase: 'ready', approvals: [waiting], remote: false, panelTaken: false }}
            >
              <PlanPane conversationId={CHAT} plans={ONE} />
            </PlanReviewContext>
          </PlanCardsContext>
        </QueryClientProvider>
      </StatusContext>,
    );
    const answers = screen.getByRole('group', { name: 'Answer the plan' });
    expect(within(answers).getByText(hint)).toBeTruthy();
    act(() => store.register({ id: 'a-command-card', order: '1', summary }));
    expect(screen.queryByText(hint)).toBeNull();
    expect(screen.getByRole('button', { name: 'No, keep planning' })).toBeTruthy();
    view.unmount();
    show({});
    expect(screen.queryByText(hint)).toBeNull();
  });

  it('answers on the card’s own text while the Work panel has not loaded', () => {
    const { rerender } = show({ plans: NONE });
    expect(screen.queryByRole('group', { name: 'Answer the plan' })).toBeNull();
    showPlan(CHAT, waiting.id, proposed.body);
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <PlanCardsContext value={[]}>
          <PlanReviewContext
            value={{ phase: 'ready', approvals: [waiting], remote: false, panelTaken: false }}
          >
            <PlanPane conversationId={CHAT} plans={NONE} />
          </PlanReviewContext>
        </PlanCardsContext>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Add CSV export' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yes, manually approve edits' })).toBeTruthy();
  });

  it('offers no answers once the plan is answered, or on a paired device', () => {
    show({ approvals: [{ ...waiting, status: 'allowed' }] });
    expect(screen.queryByRole('group', { name: 'Answer the plan' })).toBeNull();
    cleanup();
    show({ remote: true });
    expect(screen.queryByRole('group', { name: 'Answer the plan' })).toBeNull();
  });
});
