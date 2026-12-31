// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import type { Approval } from '@spark-outpost/contracts';
import { createApprovalsApi } from '../../api/approvals.ts';
import { approval as command } from '../approvals/test-approval.ts';
import { useApprovalAnswer } from '../approvals/use-approval-answer.ts';
import { StatusContext } from '../status/status-context.ts';
import { createStatusStore } from '../status/status-store.ts';
import { PlanReviewContext } from './plan-review.ts';
import { usePlanReply } from './use-plan-reply.ts';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { apiFor } from '../../places/place-queries.ts';

const approvalsApi = apiFor(LOCAL_CONNECTION, createApprovalsApi);

const plan: Approval = {
  ...command,
  id: '7f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d',
  kind: 'other',
  title: 'Approve Plan',
  createdAt: '2026-09-26T10:05:00.000Z',
  payload: { ...command.payload, command: null, plan: '# Add CSV export' },
  options: [
    { optionId: 'build', name: 'Yes, manually approve edits', kind: 'allow_once' },
    { optionId: 'reject', name: 'No, keep planning', kind: 'reject_once' },
  ],
};

const SUMMARY = { action: 'plan to review', subject: null, code: false, full: 'A plan to review' };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function chat(waiting: readonly Approval[]) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const store = createStatusStore();
  for (const card of waiting) {
    store.register({ id: card.id, order: card.createdAt, summary: SUMMARY });
  }
  const review = { phase: 'ready' as const, approvals: waiting, remote: false, panelTaken: false };
  return renderHook(
    () => ({ reply: usePlanReply('chat-a'), buttons: useApprovalAnswer(plan, () => undefined) }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>
          <StatusContext value={store}>
            <PlanReviewContext value={review}>{children}</PlanReviewContext>
          </StatusContext>
        </QueryClientProvider>
      ),
    },
  );
}

it('queues the typed message, then answers the plan with keep planning', async () => {
  const order: string[] = [];
  const decide = vi.spyOn(approvalsApi, 'decide').mockImplementation(async () => {
    order.push('answer');
    return { ...plan, status: 'denied' };
  });
  const queue = vi.fn(async () => {
    order.push('queue');
  });
  const hook = chat([plan]);
  expect(hook.result.current.reply.waiting).toBe(true);
  const deliver = hook.result.current.reply.delivery('Use tabs instead', queue);
  await act(async () => deliver?.('Use tabs instead', [], [], false));
  await waitFor(() => expect(hook.result.current.buttons.answered).toBe(true));
  expect(order).toEqual(['queue', 'answer']);
  expect(queue).toHaveBeenCalledTimes(1);
  expect(decide).toHaveBeenCalledTimes(1);
  expect(decide).toHaveBeenCalledWith(plan.id, {
    optionId: 'reject',
    scope: 'once',
    payloadHash: plan.payloadHash,
  });
});

it('keeps the message queued and shows the error on the plan’s buttons when the answer fails', async () => {
  vi.spyOn(approvalsApi, 'decide').mockRejectedValue(
    new Error('This approval was already answered.'),
  );
  const queue = vi.fn(async () => undefined);
  const hook = chat([plan]);
  const deliver = hook.result.current.reply.delivery('Use tabs instead', queue);
  await act(async () => {
    await expect(deliver?.('Use tabs instead', [], [], false)).resolves.toBeUndefined();
  });
  await waitFor(() =>
    expect(hook.result.current.buttons.error?.message).toBe('This approval was already answered.'),
  );
  expect(queue).toHaveBeenCalledTimes(1);
  expect(hook.result.current.buttons.answered).toBe(false);
  expect(hook.result.current.buttons.busy).toBe(false);
});

it('answers once when two messages are sent while the plan waits, and shows no error', async () => {
  const decide = vi
    .spyOn(approvalsApi, 'decide')
    .mockResolvedValueOnce({ ...plan, status: 'denied' })
    .mockRejectedValue(new Error('This approval was already answered.'));
  const queue = vi.fn(async () => undefined);
  const hook = chat([plan]);
  const first = hook.result.current.reply.delivery('Use tabs instead', queue);
  const second = hook.result.current.reply.delivery('And keep the header', queue);
  await act(async () => {
    await Promise.all([
      first?.('Use tabs instead', [], [], false),
      second?.('And keep the header', [], [], false),
    ]);
  });
  await waitFor(() => expect(hook.result.current.buttons.answered).toBe(true));
  expect(queue).toHaveBeenCalledTimes(2);
  expect(decide).toHaveBeenCalledTimes(1);
  expect(hook.result.current.buttons.error).toBeNull();
});

it('answers nothing when the message could not be queued', async () => {
  const decide = vi.spyOn(approvalsApi, 'decide');
  const queue = vi.fn(async () => {
    throw new Error('Disconnected');
  });
  const hook = chat([plan]);
  const deliver = hook.result.current.reply.delivery('Use tabs instead', queue);
  await act(async () => {
    await expect(deliver?.('Use tabs instead', [], [], false)).rejects.toThrow('Disconnected');
  });
  expect(decide).not.toHaveBeenCalled();
});

it('leaves a command, a chat with no queue and a waiting command card alone', () => {
  const queue = vi.fn(async () => undefined);
  const waitingPlan = chat([plan]).result.current.reply;
  expect(waitingPlan.delivery('/model sonnet', queue)).toBeNull();
  expect(waitingPlan.delivery('/review', queue)).toBeNull();
  expect(waitingPlan.delivery(' /review the parser', queue)).toBeNull();
  expect(waitingPlan.delivery('Use tabs instead', undefined)).toBeNull();
  const commandFirst = chat([command, plan]).result.current.reply;
  expect(commandFirst.waiting).toBe(false);
  expect(commandFirst.delivery('Use tabs instead', queue)).toBeNull();
});
