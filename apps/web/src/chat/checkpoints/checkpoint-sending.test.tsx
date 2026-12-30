// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CHECKPOINT_OPTION } from '@spark-outpost/contracts';
import { createApprovalsApi } from '../../api/approvals.ts';
import { checkpoint } from '../../crew/test-orchestration.ts';
import { CheckpointCard } from './CheckpointCard.tsx';
import type { CheckpointApproval } from './checkpoint-model.ts';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { apiFor } from '../../places/place-queries.ts';

const approvalsApi = apiFor(LOCAL_CONNECTION, createApprovalsApi);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const question = { question: 'Which store?', options: [], default: '' };

function show() {
  const approval = checkpoint(
    { kind: 'clarify', questions: [question] },
    { options: [{ optionId: CHECKPOINT_OPTION.answer, name: 'Answer', kind: 'allow_once' }] },
  ) as CheckpointApproval;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CheckpointCard approval={approval} />
    </QueryClientProvider>,
  );
}

it('closes the question while the answer is on its way, and opens it again if it fails', async () => {
  let fail: (error: Error) => void = () => undefined;
  vi.spyOn(approvalsApi, 'hold').mockResolvedValue({} as never);
  vi.spyOn(approvalsApi, 'decide').mockReturnValue(
    new Promise((_, reject) => {
      fail = reject;
    }),
  );
  show();
  const box = screen.getByRole('textbox');
  fireEvent.change(box, { target: { value: 'SQLite' } });
  screen.getByRole('button', { name: 'Send' }).focus();
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));

  await screen.findByText('Sending your answer…');
  expect(screen.queryByRole('textbox')).toBeNull();
  (document.activeElement as HTMLElement).blur();

  fail(new Error('The server could not be reached.'));
  expect((await screen.findByRole('alert')).textContent).toContain('could not be reached');
  await waitFor(() =>
    expect(screen.getByRole<HTMLTextAreaElement>('textbox').value).toBe('SQLite'),
  );
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Send' }));
});
