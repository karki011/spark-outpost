// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AboutMeActivity, AboutMeView, RemoteSession } from '@spark-outpost/contracts';
import { aboutMeKey } from '../../api/about-me.ts';
import { createPhoneApi } from '../../phone/phone-api.ts';
import { useMemoryPageOpener } from '../../memory/memory-route.ts';
import { AboutMeNote } from './AboutMeNote.tsx';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { apiFor } from '../../places/place-queries.ts';

const phoneApi = apiFor(LOCAL_CONNECTION, createPhoneApi);

const LINE_ID = '7f1c8a52-3a59-4c5e-9d55-0d2b1c4f8a10';
const SAVED: AboutMeActivity = { lineId: LINE_ID, text: 'Run `pnpm check` first' };

const EMPTY: AboutMeView = { text: '', lines: [], usedChars: 0, maxChars: 1500, sentChars: 0 };
const WITH_LINE: AboutMeView = {
  ...EMPTY,
  text: SAVED.text,
  usedChars: SAVED.text.length,
  sentChars: SAVED.text.length,
  lines: [
    {
      id: LINE_ID,
      text: SAVED.text,
      kind: 'line',
      source: 'chat',
      conversationId: null,
      conversationTitle: null,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
};

function serve(start: AboutMeView) {
  const deletes: string[] = [];
  const fetched = vi.fn(async (url: string, init: RequestInit = {}) => {
    if (init.method === 'DELETE') deletes.push(url);
    return new Response(JSON.stringify(init.method === 'DELETE' ? EMPTY : start), {
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetched);
  return { deletes, fetched };
}

function Opened({ onOpen }: { onOpen: () => void }) {
  useMemoryPageOpener(onOpen);
  return null;
}

function show(note: AboutMeActivity, remote = false, cached?: AboutMeView) {
  vi.spyOn(phoneApi, 'session').mockResolvedValue({ remote } as RemoteSession);
  const onOpen = vi.fn();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
  });
  if (cached) client.setQueryData(aboutMeKey, cached);
  render(
    <QueryClientProvider client={client}>
      <Opened onOpen={onOpen} />
      <AboutMeNote note={note} />
    </QueryClientProvider>,
  );
  return { onOpen, client };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the About me note in a chat', () => {
  it('shows the remembered line and Undo removes it without forgetting', async () => {
    const server = serve(WITH_LINE);
    show(SAVED);
    const undo = await screen.findByRole('button', {
      name: 'Undo remembering “Run `pnpm check` first”',
    });
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('Remembered');
    expect(note.querySelector('code')?.textContent).toBe('pnpm check');
    expect(note.querySelector('svg')).toBeTruthy();

    fireEvent.click(undo);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Not remembered'));
    expect(server.deletes).toEqual([`/api/about-me/${LINE_ID}?forget=false`]);
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('status'));
  });

  it('asks again before trusting a cached list that predates the line', async () => {
    serve(WITH_LINE);
    show(SAVED, false, EMPTY);
    expect(
      await screen.findByRole('button', { name: 'Undo remembering “Run `pnpm check` first”' }),
    ).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Remembered');
  });

  it('reads Not remembered when the line is no longer in About me', async () => {
    serve(EMPTY);
    show(SAVED);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Not remembered'));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says About me is full and opens the Memory page', async () => {
    serve(EMPTY);
    const { onOpen } = show({ full: true });
    expect(screen.getByRole('status').textContent).toContain(
      'About me is full, so this wasn’t saved.',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Open Memory' }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('shows the text without buttons, and asks the server nothing, on a paired device', async () => {
    const server = serve(WITH_LINE);
    const { client } = show(SAVED, true);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Remembered');
    cleanup();
    const full = show({ full: true }, true);
    await waitFor(() => expect(full.client.isFetching()).toBe(0));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('About me is full, so this wasn’t saved.');
    expect(server.fetched).not.toHaveBeenCalled();
  });
});
