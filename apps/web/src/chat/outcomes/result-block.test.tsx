// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Run } from '@spark-outpost/contracts';
import type { CheckpointApproval } from '../checkpoints/checkpoint-model.ts';
import { approval } from '../approvals/test-approval.ts';
import { ResultBlock } from './ResultBlock.tsx';

const kept = {
  ...approval,
  kind: 'checkpoint',
  status: 'allowed',
  decidedBy: 'level',
  decisionOptionId: 'keep',
  payload: {
    ...approval.payload,
    checkpoint: {
      kind: 'accept',
      reason: '',
      keptBy: 'full-auto',
      keptNote: null,
      keptAt: { branch: 'main', commit: null },
      files: [{ path: 'notes.txt', change: 'modified' }],
      lines: null,
    },
  },
} as unknown as CheckpointApproval;

function show(variant: 'kept' | 'reverted', revertible: Run | null, taskId: string | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ResultBlock
        approval={kept}
        variant={variant}
        runIds={[approval.runId]}
        revertible={revertible}
        taskId={taskId}
        conversationId="00000000-0000-4000-8000-000000000002"
        onReview={null}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 404 })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Kept line', () => {
  it('keeps the turn’s own files apart from what is in the folder now', () => {
    show('kept', null, '00000000-0000-4000-8000-000000000003');
    const toggle = screen.getByRole('button', { name: /^Kept · 1 file/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region', { name: 'In this folder now' })).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBeTruthy();
    const own = screen.getByRole('list', { name: 'Kept files' });
    expect(own.textContent).toBe('notes.txt modified');
    const now = screen.getByRole('region', { name: 'In this folder now' });
    expect(now.contains(own)).toBe(false);
    expect(within(now).queryByRole('list', { name: 'Kept files' })).toBeNull();
  });

  it('shows only the stored files when the turn has no task', () => {
    show('kept', null, null);
    fireEvent.click(screen.getByRole('button', { name: /^Kept · 1 file/ }));
    expect(screen.getByRole('list', { name: 'Kept files' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'In this folder now' })).toBeNull();
  });

  it('says a mode-kept turn reverted later was reverted, once, with no keep wording', () => {
    show('reverted', null, null);
    const region = screen.getByRole('region', { name: 'Reverted' });
    expect(region.textContent).not.toContain('Kept by');
    expect(within(region).getByRole('status').textContent).toBe('Reverted to before this run.');
    cleanup();
    const run = {
      id: approval.runId,
      conversationId: '00000000-0000-4000-8000-000000000002',
      revertedAt: '2026-12-20T10:00:00.000Z',
    } as unknown as Run;
    show('reverted', run, null);
    const again = screen.getByRole('region', { name: 'Reverted' });
    expect(again.textContent).not.toContain('Kept by');
    expect(within(again).getAllByRole('status')).toHaveLength(1);
    expect(again.textContent).toBe('Reverted to before this run.');
  });
});
