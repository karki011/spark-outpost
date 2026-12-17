// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { workflowSchema } from '@spark-outpost/contracts';
import { WorkflowViewSteps } from './WorkflowViewSteps.tsx';

afterEach(cleanup);

const LONG = `Gather the brief for the pull request.\n${'Check every gate. '.repeat(20)}`;

const workflow = workflowSchema.parse({
  id: 'pr-review',
  name: 'PR Review',
  steps: [
    { id: 'triage', sparkId: '3f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c01', prompt: LONG },
    {
      id: 'verdict',
      sparkId: '3f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c02',
      dependsOn: ['triage'],
      prompt: 'Sum up the findings.',
    },
  ],
});

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WorkflowViewSteps workflow={workflow} labels={labels} sparkById={new Map()} />
    </QueryClientProvider>,
  );
}

const labels = new Map([
  ['triage', 'Triage'],
  ['verdict', 'Verdict'],
]);

it('shows each step as one row and opens its details on demand', () => {
  show();

  const row = screen.getByRole('button', { name: /^Triage\. Starts first/ });
  expect(row.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('group', { name: 'Triage details' })).toBeNull();

  fireEvent.click(row);

  expect(row.getAttribute('aria-expanded')).toBe('true');
  const details = screen.getByRole('group', { name: 'Triage details' });
  expect(details.textContent).toContain(LONG.trim());
  expect(screen.queryByRole('group', { name: 'Verdict details' })).toBeNull();
});

it('opens and closes every step at once', () => {
  show();

  fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
  expect(screen.getByRole('group', { name: 'Triage details' })).toBeTruthy();
  expect(screen.getByRole('group', { name: 'Verdict details' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
  expect(screen.queryByRole('group', { name: 'Triage details' })).toBeNull();
});
