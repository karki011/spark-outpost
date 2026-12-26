// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AboutMeSuggested } from './AboutMeSuggested.tsx';

const LINE = {
  id: '7f1c8a52-3a59-4c5e-9d55-0d2b1c4f8a10',
  text: 'Prefers pnpm over yarn',
  section: null,
  conversationId: null,
  conversationTitle: null,
  readOutside: false,
  createdAt: '2026-12-01T10:00:00.000Z',
};

function answers(...replies: [number, unknown][]) {
  vi.stubGlobal('fetch', async () => {
    const [status, body] = replies.length > 1 ? replies.shift()! : replies[0]!;
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AboutMeSuggested onDecided={() => {}} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('what agents suggested about you', () => {
  it('says when it could not be loaded, and loads on Try again', async () => {
    answers([500, { error: 'The database is busy.' }], [200, { suggested: [LINE] }]);
    show();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Couldn’t load what agents suggested.');
    expect(screen.queryByText('Suggested by agents:')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Suggested by agents:')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows nothing when no agent suggested anything', async () => {
    answers([200, { suggested: [] }]);
    show();
    await vi.waitFor(() => expect(screen.queryByText('Suggested by agents:')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says a suggestion is no longer waiting after it has left, and moves to the next one', async () => {
    const other = {
      ...LINE,
      id: '0b6f0b0e-4a53-4d0e-8c56-6a1b7f1f2c11',
      text: 'Works in Kathmandu',
    };
    const sent: { url: string; body: unknown }[] = [];
    let waiting = [LINE, other];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const json = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      if (init?.method !== 'POST') return json(200, { suggested: waiting });
      sent.push({ url: String(url), body: JSON.parse(String(init.body)) });
      waiting = [other];
      return json(404, { error: 'That suggestion is no longer waiting.' });
    });
    show();
    fireEvent.click(await screen.findByText('Prefers pnpm over yarn.'));
    fireEvent.click(screen.getByRole('button', { name: 'Keep: Prefers pnpm over yarn' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('That suggestion is no longer waiting.');
    await vi.waitFor(() => expect(screen.queryByText('Prefers pnpm over yarn.')).toBeNull());
    expect(screen.getByRole('alert').textContent).toBe('That suggestion is no longer waiting.');
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent).toContain('Works in Kathmandu.'),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toMatchObject({ campId: null });
  });
});
