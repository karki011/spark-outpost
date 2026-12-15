// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { Approval } from '@spark-outpost/contracts';
import { StepEvidence } from './StepEvidence.tsx';
afterEach(cleanup);

it('shows only this step’s recorded tools, files and resolved decisions on demand', async () => {
  const card = {
    id: 'one',
    runId: 'step',
    title: 'Read a file',
    status: 'allowed',
    decidedBy: 'user',
  } as Approval;
  render(
    <StepEvidence
      runId="step"
      chat={{
        approvals: [
          card,
          { ...card, id: 'two', runId: 'other', title: 'Other decision' },
          { ...card, id: 'three', status: 'pending', title: 'Pending' },
        ],
        activity: {
          step: [
            {
              name: 'Inspect changes',
              toolCallId: 'call',
              done: true,
              diffs: [{ path: 'checks.ts', added: 3, removed: 2 }],
            },
            { name: 'Private', reasoningId: 'r', done: true },
          ],
          other: [{ name: 'Other tool', toolCallId: 'other-call', done: true }],
        },
      }}
    />,
  );
  expect(screen.queryByText('Inspect changes')).toBeNull();
  fireEvent.click(screen.getByText('Step activity'));
  expect(await screen.findByText('Inspect changes')).toBeTruthy();
  expect(screen.getByText('checks.ts')).toBeTruthy();
  expect(screen.getByText(/allowed by user/)).toBeTruthy();
  expect(screen.queryByText(/Other decision|Pending|Other tool|Private/)).toBeNull();
});
