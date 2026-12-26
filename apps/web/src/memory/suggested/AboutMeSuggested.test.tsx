// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AboutMeSuggested } from './AboutMeSuggested.tsx';

vi.mock('../MemoryReceipt.tsx', () => ({
  MemoryReceipt: ({ receipt }: { receipt: { operationId: string; outcome: string } }) => (
    <p>
      receipt {receipt.outcome} {receipt.operationId}
    </p>
  ),
}));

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

  it('asks again with the same operation when the answer to Keep was lost, and shows the receipt', async () => {
    const sent: { operationId: string }[] = [];
    const result = {
      operationId: '5d0c1f6e-8a47-4c1b-9a51-3f1f0e7b2c12',
      outcome: 'added',
      reason: null,
      target: { kind: 'about_me' },
      lineId: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
      undoUntil: '2099-01-01T00:00:00.000Z',
      undone: false,
    };
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
      if (init?.method !== 'POST') return json({ suggested: sent.length > 0 ? [] : [LINE] });
      sent.push(JSON.parse(String(init.body)) as { operationId: string });
      if (sent.length === 1) throw new TypeError('Failed to fetch');
      return json({ result });
    });
    show();
    fireEvent.click(await screen.findByText('Prefers pnpm over yarn.'));
    fireEvent.click(screen.getByRole('button', { name: 'Keep: Prefers pnpm over yarn' }));
    expect(await screen.findByText(`receipt added ${result.operationId}`)).toBeTruthy();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.operationId).toBe(sent[0]!.operationId);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the sentence and its operation when the replay fails too, so the next Keep shows the receipt', async () => {
    const sent: { operationId: string }[] = [];
    const result = {
      operationId: '5d0c1f6e-8a47-4c1b-9a51-3f1f0e7b2c12',
      outcome: 'added',
      reason: null,
      target: { kind: 'about_me' },
      lineId: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
      undoUntil: '2099-01-01T00:00:00.000Z',
      undone: false,
    };
    let lists = 0;
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
      if (init?.method !== 'POST') {
        lists += 1;
        return json({ suggested: lists > 1 ? [] : [LINE] });
      }
      sent.push(JSON.parse(String(init.body)) as { operationId: string });
      if (sent.length < 3) throw new TypeError('Failed to fetch');
      return json({ result });
    });
    show();
    fireEvent.click(await screen.findByText('Prefers pnpm over yarn.'));
    const keepButton = () => screen.getByRole('button', { name: 'Keep: Prefers pnpm over yarn' });
    fireEvent.click(keepButton());
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    await vi.waitFor(() => expect(keepButton().hasAttribute('disabled')).toBe(false));
    expect(lists).toBe(1);
    fireEvent.click(keepButton());
    expect(await screen.findByText(`receipt added ${result.operationId}`)).toBeTruthy();
    expect(new Set(sent.map((request) => request.operationId)).size).toBe(1);
    expect(sent).toHaveLength(3);
  });
});
