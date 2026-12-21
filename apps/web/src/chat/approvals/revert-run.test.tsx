// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RevertRunResponse, Run, RunRevertCheck } from '@spark-outpost/contracts';
import { RevertRun } from './RevertRun.tsx';

const TURN = '00000000-0000-4000-8000-000000000001';
const CHAT = '00000000-0000-4000-8000-000000000002';

function answer(check: RunRevertCheck, done?: RevertRunResponse) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith(`/runs/${TURN}/revert-check`)) return Response.json(check);
      if (init?.method === 'POST' && done) return Response.json(done);
      return new Response('{}', { status: 404 });
    }),
  );
}

function show() {
  const run = { id: TURN, conversationId: CHAT, revertedAt: null } as unknown as Run;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RevertRun run={run} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Revert to before this run' }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const notes = { path: 'notes.txt', change: 'modified' } as const;
const added = { path: 'new.txt', change: 'added' } as const;

describe('Revert to before this run', () => {
  it('names the files it will skip before and after reverting', async () => {
    answer(
      { revertible: true, revertedAt: null, restore: [added], skipped: [notes], reason: null },
      { restored: [added], skipped: [notes], revertedAt: '2026-12-20T10:00:00.000Z' },
    );
    show();
    const group = await screen.findByRole('group', { name: 'Revert to before this run' });
    expect(await screen.findByText('Revert 1 file?')).toBeTruthy();
    expect(group.textContent).toContain('Skipped 1 file.');
    expect(group.textContent).toContain('Changed after this run, so not reverted.');
    expect(group.textContent).toContain('notes.txt');

    fireEvent.click(screen.getByRole('button', { name: 'Revert' }));

    expect(await screen.findByText('Reverted 1 file.')).toBeTruthy();
    expect(screen.getByText('Skipped 1 file.')).toBeTruthy();
    expect(screen.getByText('notes.txt')).toBeTruthy();
  });

  it('offers nothing to confirm when every file changed after the run', async () => {
    const reason = 'Every file this run changed was changed again after it.';
    answer({ revertible: false, revertedAt: null, restore: [], skipped: [notes], reason });
    show();
    expect(await screen.findByText(reason)).toBeTruthy();
    expect(screen.getByText('Skipped 1 file.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Revert' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });
});
