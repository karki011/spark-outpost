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
  it('asks in one line and folds the file lists behind Files', async () => {
    answer(
      { revertible: true, revertedAt: null, restore: [added], skipped: [notes], reason: null },
      { restored: [added], skipped: [notes], revertedAt: '2026-12-20T10:00:00.000Z' },
    );
    show();
    const group = await screen.findByRole('group', { name: 'Revert to before this run' });
    const revert = await screen.findByRole('button', { name: 'Revert' });
    expect(group.querySelector('.quiet-sum')?.textContent).toBe(
      'Revert 1 file? · skip 1 changed since',
    );
    expect(document.activeElement).toBe(revert);
    expect(revert.className).toBe('btn soft xs');
    expect(screen.getByRole('button', { name: 'Keep changes' }).className).toBe('btn ghost xs');
    expect(screen.queryByRole('list')).toBeNull();

    const fold = screen.getByRole('button', { name: 'Files' });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(fold.getAttribute('aria-controls')).toBeNull();
    fireEvent.click(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    const panel = document.getElementById(fold.getAttribute('aria-controls') ?? '');
    expect(panel?.textContent).toContain('Only files this run changed go back');
    expect(screen.getByRole('list', { name: 'Files to revert' }).textContent).toBe('new.txt added');
    expect(screen.getByRole('list', { name: 'Skipped files' }).textContent).toBe(
      'notes.txt changed',
    );
    expect(group.textContent).toContain('Changed after this run, so not reverted.');
    fireEvent.click(fold);
    expect(screen.queryByRole('list')).toBeNull();

    fireEvent.click(revert);

    const done = await screen.findByRole('status');
    expect(done.textContent).toBe('Reverted 1 file · skipped 1 changed since');
    fireEvent.click(screen.getByRole('button', { name: 'Files' }));
    expect(screen.getByRole('list', { name: 'Skipped files' }).textContent).toBe(
      'notes.txt changed',
    );
  });

  it('says a clean revert in one line with nothing to fold', async () => {
    answer(
      { revertible: true, revertedAt: null, restore: [added], skipped: [], reason: null },
      { restored: [added], skipped: [], revertedAt: '2026-12-20T10:00:00.000Z' },
    );
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Revert' }));
    expect((await screen.findByRole('status')).textContent).toBe('Reverted 1 file.');
    expect(screen.queryByRole('button', { name: 'Files' })).toBeNull();
  });

  it('gives a refusal one quiet line with Close, and Close puts the button back', async () => {
    const reason = 'Another chat worked in this folder at the same time.';
    answer({ revertible: false, revertedAt: null, restore: [], skipped: [], reason });
    show();
    const close = await screen.findByRole('button', { name: 'Close' });
    const group = screen.getByRole('group', { name: 'Revert to before this run' });
    expect(group.querySelectorAll('.quiet-line')).toHaveLength(1);
    expect(group.querySelector('.quiet-sum')?.textContent).toBe(reason);
    expect(screen.queryByRole('button', { name: 'Revert' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Files' })).toBeNull();
    fireEvent.click(close);
    expect(screen.getByRole('button', { name: 'Revert to before this run' })).toBeTruthy();
  });

  it('folds the skipped files when every file changed after the run', async () => {
    const reason = 'Every file this run changed was changed again after it.';
    answer({ revertible: false, revertedAt: null, restore: [], skipped: [notes], reason });
    show();
    expect(await screen.findByText(reason)).toBeTruthy();
    expect(screen.queryByText('Skipped 1 file.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Files' }));
    expect(screen.getByText('Skipped 1 file.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Revert' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });
});
