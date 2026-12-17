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

it('folds long step instructions until the user opens them', () => {
  show();

  const toggle = screen.getByRole('button', { name: 'Show instructions for Triage' });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  const prompt = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
  expect(prompt?.className).toContain('clipped');

  fireEvent.click(toggle);

  const hide = screen.getByRole('button', { name: 'Hide instructions for Triage' });
  expect(hide.getAttribute('aria-expanded')).toBe('true');
  expect(prompt?.className).not.toContain('clipped');
  expect(prompt?.textContent).toBe(LONG.trim());
});

it('shows short instructions whole, with nothing to open', () => {
  show();

  expect(screen.getByText('Sum up the findings.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /instructions for Verdict/ })).toBeNull();
});
