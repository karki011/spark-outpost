// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RailFlag } from '@spark-outpost/contracts';
import { FlagGroupLine } from './RailFlags.tsx';
import { sendFlag } from './send-flag-fixture.ts';

const CHAT = '22222222-2222-4222-8222-222222222222';
const posted: string[] = [];

beforeEach(() => {
  posted.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      const id = /rail-flags\/([^/]+)\/decision/.exec(url)?.[1];
      if (!id) return new Response('{}', { status: 404 });
      posted.push(id);
      const index = Number(id.slice(-12));
      return Response.json(sendFlag(index, { status: 'dismissed' }));
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(flags: RailFlag[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <FlagGroupLine flags={flags} conversationId={CHAT} />
    </QueryClientProvider>,
  );
}

const many = () => Array.from({ length: 21 }, (_, index) => sendFlag(index + 1));
const details = () => screen.getByRole('button', { name: 'Details' });

describe('a turn’s send flags', () => {
  it('keeps one flag as a plain line with its own title', () => {
    const { container } = show([sendFlag(1)]);
    expect(container.querySelectorAll('.flag-line')).toHaveLength(1);
    expect(container.textContent).toContain(
      'Flag: Claude sent data to site1.example.com after reading web page https://docs.example.com',
    );
  });

  it('shows many flags as one line with one Details button', () => {
    const { container } = show(many());
    expect(container.querySelectorAll('.flag-line')).toHaveLength(1);
    expect(container.querySelector('.flag-line')?.textContent).toBe(
      'Flag: Claude sent data to 21 sites after reading web pagesDetails',
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(details().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('unfolds and folds with a real button, listing each destination and what was read', () => {
    show(many());
    expect(details().tagName).toBe('BUTTON');
    expect(details().getAttribute('type')).toBe('button');
    fireEvent.click(details());
    expect(details().getAttribute('aria-expanded')).toBe('true');
    const list = screen.getByRole('list');
    expect(details().getAttribute('aria-controls')).toBe(list.closest('[id]')?.id);
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(21);
    expect(rows[0]?.textContent).toBe('to site1.example.comGot it');
    expect(screen.getByText(/^Each was sent after reading/).textContent).toBe(
      'Each was sent after reading web page https://docs.example.com.',
    );
    expect(screen.getByRole('region', { name: 'Flagged by Spark' }).textContent).toContain(
      "The agent did this without asking. Spark didn't stop the run. Spark can't revert this.",
    );
    fireEvent.click(details());
    expect(details().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('names what was read on each row when the rows differ', () => {
    const other = sendFlag(2, { title: 'Claude sent data to b.test after reading .env' });
    show([sendFlag(1), other]);
    fireEvent.click(details());
    expect(screen.queryByText(/^Each was sent after reading/)).toBeNull();
    const rows = screen.getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toEqual([
      'to site1.example.com after reading web page https://docs.example.comGot it',
      'to b.test after reading .envGot it',
    ]);
  });

  it('dismisses one destination or all that are still open', async () => {
    const flags = [sendFlag(1), sendFlag(2, { status: 'dismissed' }), sendFlag(3)];
    show(flags);
    expect(screen.getByText(/1 dismissed\./)).toBeTruthy();
    fireEvent.click(details());
    fireEvent.click(screen.getByRole('button', { name: 'Got it: to site1.example.com' }));
    await waitFor(() => expect(posted).toEqual([flags[0]!.id]));
    const all = screen.getByRole('button', { name: 'Got it for all 2' });
    await waitFor(() => expect(all.hasAttribute('disabled')).toBe(false));
    fireEvent.click(all);
    await waitFor(() => expect(posted.slice(1)).toEqual([flags[0]!.id, flags[2]!.id]));
  });
});
