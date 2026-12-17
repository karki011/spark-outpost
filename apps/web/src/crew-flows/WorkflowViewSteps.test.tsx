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

function show(shown = workflow) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <WorkflowViewSteps workflow={shown} labels={labels} sparkById={new Map()} />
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

it('describes a closed row with its instruction preview', () => {
  show();

  const row = screen.getByRole('button', { name: /^Verdict\./ });
  const peek = document.getElementById(row.getAttribute('aria-describedby') ?? '');
  expect(peek?.textContent).toBe('Sum up the findings.');

  fireEvent.click(row);
  expect(row.hasAttribute('aria-describedby')).toBe(false);
});

it('keeps the indentation of the saved instructions', () => {
  const indented = {
    ...workflow,
    steps: [{ ...workflow.steps[0]!, prompt: '\r\n    first\n      child\n' }],
  };
  show(indented);

  fireEvent.click(screen.getByRole('button', { name: /^Triage\./ }));
  const details = screen.getByRole('group', { name: 'Triage details' });
  expect(details.querySelector('.wf-view-prompt')?.textContent).toBe('    first\n      child');
});

it('opens rows that share an id one at a time', () => {
  const twice = { ...workflow, steps: [workflow.steps[1]!, workflow.steps[1]!] };
  show(twice);

  const rows = screen.getAllByRole('button', { name: /^Verdict\./ });
  fireEvent.click(rows[0]!);
  expect(rows[0]!.getAttribute('aria-expanded')).toBe('true');
  expect(rows[1]!.getAttribute('aria-expanded')).toBe('false');
});

it('keeps a row open on its own step when the steps are reordered', () => {
  const view = show();
  fireEvent.click(screen.getByRole('button', { name: /^Verdict\./ }));

  const swapped = { ...workflow, steps: [workflow.steps[1]!, workflow.steps[0]!] };
  view.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <WorkflowViewSteps workflow={swapped} labels={labels} sparkById={new Map()} />
    </QueryClientProvider>,
  );

  expect(screen.getByRole('button', { name: /^Verdict\./ }).getAttribute('aria-expanded')).toBe(
    'true',
  );
  expect(screen.getByRole('button', { name: /^Triage\./ }).getAttribute('aria-expanded')).toBe(
    'false',
  );
});
