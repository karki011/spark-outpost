// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Approval, ThreadRow } from '@spark-outpost/contracts';
import { threadRow } from '../threads/thread-row-fixture.ts';
import { ApprovalCard } from './ApprovalCard.tsx';
import { approval as command } from './test-approval.ts';

const PARENT = '11111111-1111-4111-8111-111111111111';
const THREAD = '22222222-2222-4222-8222-222222222222';
const LINE = 'Settled by this chat’s agent · Order emails · You asked';

const pending: Approval = {
  ...command,
  kind: 'spark_action',
  title: 'Settle “Order emails”?',
  payload: {
    ...command.payload,
    command: null,
    cwd: null,
    sparkAction: {
      action: 'settle_thread',
      parent: { id: PARENT, title: 'Orders refactor' },
      thread: { id: THREAD, title: 'Order emails' },
      reason: 'You asked',
    },
  },
  options: [
    { optionId: 'confirm', name: 'Settle', kind: 'allow_once' },
    { optionId: 'decline', name: 'Don’t', kind: 'reject_once' },
  ],
};

function answered(decidedBy: 'level' | 'user', state: 'done' | 'failed'): Approval {
  const message = state === 'done' ? 'Settled “Order emails”.' : 'It needs you.';
  return {
    ...pending,
    status: 'allowed',
    decidedBy,
    decisionOptionId: 'confirm',
    payload: { ...pending.payload, sparkResult: { state, message, url: null } },
  };
}

const open = threadRow({ id: THREAD, title: 'Order emails', status: 'ready_for_review' });
const settledBy = (approvalId: string): ThreadRow => ({
  ...open,
  status: 'done',
  settled: { at: '2026-12-21T10:00:00.000Z', by: 'agent', reason: 'You asked', approvalId },
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(shown: Approval, row: ThreadRow) {
  const state = { row };
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith('/reopen')) {
      state.row = open;
      return Response.json({ parentId: PARENT, thread: open });
    }
    return Response.json({ threads: [state.row] });
  });
  vi.stubGlobal('fetch', fetch);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ApprovalCard approval={shown} provider="claude" agent="Claude" repo={null} />
    </QueryClientProvider>,
  );
  return fetch;
}

const undo = () => screen.queryByRole('button', { name: 'Undo: reopen Order emails' });

describe('a thread the camp conversation’s agent settled', () => {
  it.each(['level', 'user'] as const)(
    'reads as one line whose Undo reopens it, decided by %s',
    async (decidedBy) => {
      const fetch = show(answered(decidedBy, 'done'), settledBy(pending.id));
      expect(screen.getByRole('group', { name: LINE })).toBeTruthy();
      await waitFor(() => expect(undo()).not.toBeNull());
      undo()!.focus();
      fireEvent.click(undo()!);
      await waitFor(() => expect(undo()).toBeNull());
      expect(document.activeElement).toBe(screen.getByRole('group', { name: LINE }));
      expect(screen.getByRole('status').textContent).toBe('Reopened');
      expect(
        fetch.mock.calls.some(([input]) => String(input).endsWith(`/threads/${THREAD}/reopen`)),
      ).toBe(true);
      expect(screen.getByRole('group', { name: LINE })).toBeTruthy();
    },
  );

  it.each([
    ['it was reopened', open],
    ['a later settle replaced it', settledBy('99999999-9999-4999-8999-999999999999')],
  ])('offers no Undo once %s', async (_when, row) => {
    const fetch = show(answered('level', 'done'), row);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await fetch.mock.results[0]!.value;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByText(LINE)).toBeTruthy();
    expect(undo()).toBeNull();
  });

  it('asks first with the reason and what stays, when the mode wants a card', () => {
    show(pending, open);
    const card = screen.getByRole('group', { name: /^Settle “Order emails”\?/ });
    expect(card.textContent).toContain('Claude wants to mark a thread done.');
    expect(card.textContent).toContain('You asked');
    expect(card.textContent).toContain('Its branch and pull request stay as they are');
    expect(screen.queryByText(LINE)).toBeNull();
  });

  it('says a failed settle failed', () => {
    show(answered('user', 'failed'), open);
    expect(screen.getByRole('status').textContent).toContain('It failed.');
    expect(screen.queryByText(LINE)).toBeNull();
  });
});
