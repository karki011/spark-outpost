// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MEMORY_LEARNING_LIMITS,
  aboutMeRows,
  aboutMeUsedChars,
  type AboutMeView,
  type RemoteSession,
} from '@spark-outpost/contracts';
import { aboutMeKey } from '../api/about-me.ts';
import { createPhoneApi } from '../phone/phone-api.ts';
import { MemoryPage } from './MemoryPage.tsx';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const phoneApi = apiFor(LOCAL_CONNECTION, createPhoneApi);

interface Call {
  method: string;
  path: string;
  body: unknown;
}

interface Refusal {
  error: string;
  reason: string;
  rows: number[];
}

function viewOf(text: string, facts: Partial<AboutMeView> = {}): AboutMeView {
  const rows = aboutMeRows(text);
  const usedChars = aboutMeUsedChars(rows);
  return {
    text: rows.join('\n'),
    lines: rows.map((row, index) => ({
      id: `7f1c8a52-3a59-4c5e-9d55-0d2b1c4f8a${10 + index}`,
      text: row,
      kind: row.startsWith('#') ? 'heading' : 'line',
      source: 'you',
      conversationId: null,
      conversationTitle: null,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    })),
    usedChars,
    maxChars: 1500,
    sentChars: usedChars,
    ...facts,
  };
}

const HISTORY_OFF = {
  available: true,
  enabled: false,
  provider: 'claude',
  modelLabel: null,
  preview: null,
};

const SUGGESTIONS_OFF = {
  historyEnabled: false,
  enabled: false,
  since: null,
  reviewing: false,
  waitingOn: null,
  lastReviewedAt: null,
  chatsReadToday: 0,
  suggestions: [],
  dismissed: 0,
};

const LEARNING_OFF = {
  suggestionsEnabled: false,
  enabled: false,
  provider: 'claude',
  model: null,
  limits: MEMORY_LEARNING_LIMITS,
  saved: 0,
  learned: 0,
  paused: 0,
  full: false,
  entries: [],
};

function holdSaves(): () => void {
  const quick = globalThis.fetch;
  let finish = () => {};
  const held = new Promise<void>((done) => (finish = done));
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if ((init.method ?? 'GET') !== 'GET') await held;
    return quick(url, init);
  });
  return finish;
}

function fakeServer(start: string, facts: Partial<AboutMeView> = {}) {
  let saved = start;
  const calls: Call[] = [];
  const refusals: Refusal[] = [];
  const answer = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    if (String(url).includes('/memory/camps')) return answer(200, { camps: [] });
    if (String(url).includes('/memory/history')) return answer(200, HISTORY_OFF);
    if (String(url).includes('/memory/suggestions')) return answer(200, SUGGESTIONS_OFF);
    if (String(url).includes('/memory/suggested')) return answer(200, { suggested: [] });
    if (String(url).includes('/memory/learning')) return answer(200, LEARNING_OFF);
    if (method === 'GET') return answer(200, viewOf(saved, facts));
    const body = JSON.parse(String(init.body)) as { text: string };
    calls.push({ method, path: url, body });
    const refusal = refusals.shift();
    if (refusal) return answer(409, refusal);
    saved = body.text;
    return answer(200, viewOf(saved, facts));
  });
  return {
    calls,
    refuseNext: (refusal: Refusal) => refusals.push(refusal),
    learn: (line: string) => {
      saved = `${saved}\n${line}`;
      return viewOf(saved, facts);
    },
  };
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

function show(remote = false, client = newClient()) {
  vi.spyOn(phoneApi, 'session').mockResolvedValue({ remote } as RemoteSession);
  render(
    <QueryClientProvider client={client}>
      <MemoryPage onOpenChat={() => {}} />
    </QueryClientProvider>,
  );
  return { client };
}

const editor = async () =>
  (await screen.findByRole('textbox', { name: 'About me' })) as HTMLTextAreaElement;
const saveButton = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
const type = (field: HTMLTextAreaElement, value: string) =>
  fireEvent.change(field, { target: { value } });
const statuses = () => screen.queryAllByRole('status').map((status) => status.textContent);

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the Memory page', () => {
  it('starts with an empty editor, the hint and nothing to save', async () => {
    fakeServer('');
    show();
    const field = await editor();
    expect(field.value).toBe('');
    expect(field.placeholder).toBe('I prefer short answers');
    expect(field.rows).toBe(8);
    expect(field.maxLength).toBe(4000);
    expect(screen.getByRole('button', { name: 'More about About me' })).toBeTruthy();
    expect(document.getElementById(field.getAttribute('aria-describedby')!)?.textContent).toContain(
      'Short lines about how you work',
    );
    expect(screen.getByText('0 of 1,500 characters')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Revert' })).toBeNull();
    expect(statuses()).toEqual([]);
  });

  it('saves the typed document and shows it as the server keeps it', async () => {
    const server = fakeServer('I prefer short answers');
    show();
    const field = await editor();
    expect(field.value).toBe('I prefer short answers');
    const typed = '## Style\n- I prefer short answers\n\n- Run `pnpm check` first\n';
    type(field, typed);
    expect(saveButton().disabled).toBe(false);
    fireEvent.click(saveButton());

    await waitFor(() =>
      expect(field.value).toBe('## Style\nI prefer short answers\nRun `pnpm check` first'),
    );
    expect(server.calls).toEqual([
      {
        method: 'PUT',
        path: '/api/about-me',
        body: { text: typed, base: 'I prefer short answers' },
      },
    ]);
    expect(statuses()).toEqual(['Saved']);
    expect(saveButton().disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Revert' })).toBeNull();

    type(field, `${field.value}\nCall me Ada`);
    expect(statuses()).toEqual([]);
  });

  it.each([
    ['⌘S', { key: 's', metaKey: true }],
    ['Ctrl+S', { key: 's', ctrlKey: true }],
  ])('saves with %s in the editor and keeps the browser from handling it', async (_name, keys) => {
    const server = fakeServer('');
    show();
    const field = await editor();
    expect(fireEvent.keyDown(field, keys)).toBe(false);
    expect(server.calls).toEqual([]);

    type(field, 'Call me Ada');
    expect(fireEvent.keyDown(field, { key: 's' })).toBe(true);
    expect(fireEvent.keyDown(field, keys)).toBe(false);
    await waitFor(() => expect(statuses()).toEqual(['Saved']));
    expect(server.calls).toEqual([
      { method: 'PUT', path: '/api/about-me', body: { text: 'Call me Ada', base: '' } },
    ]);
  });

  it('reverts to the saved text and returns focus to the editor', async () => {
    const server = fakeServer('Call me Ada');
    show();
    const field = await editor();
    type(field, 'Call me Grace');
    fireEvent.click(screen.getByRole('button', { name: 'Revert' }));
    expect(field.value).toBe('Call me Ada');
    expect(document.activeElement).toBe(field);
    expect(saveButton().disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Revert' })).toBeNull();
    expect(server.calls).toEqual([]);
  });

  it('counts the draft live the way the server does and warns in words when over', async () => {
    fakeServer('Call me Ada');
    show();
    const field = await editor();
    expect(screen.getByText('11 of 1,500 characters')).toBeTruthy();
    type(field, '## Git\n\n-  Always use pnpm  \n1. Call me Ada\n');
    expect(screen.getByText('32 of 1,500 characters')).toBeTruthy();
    expect(statuses()).toEqual([]);

    type(field, Array.from({ length: 15 }, (_, at) => `${at}`.padEnd(100, 'a')).join('\n'));
    expect(screen.getByText('1,500 of 1,500 characters')).toBeTruthy();
    expect(statuses()).toEqual(['About me is full. Remove or merge lines to add more.']);

    type(field, `${field.value}\nb`);
    expect(statuses()).toEqual(['1,501 of 1,500 characters. Shorten or remove rows.']);
    expect(screen.getByRole('status').querySelector('svg')).toBeTruthy();
    expect(saveButton().disabled).toBe(false);
  });

  it('shows the server’s refusal with its row and keeps the draft', async () => {
    const server = fakeServer('Call me Ada');
    show();
    const field = await editor();
    server.refuseNext({
      error: 'Row 3 is longer than 200 characters.',
      reason: 'too_long',
      rows: [3],
    });
    const typed = `Call me Ada\nshort\n${'a'.repeat(201)}`;
    type(field, typed);
    fireEvent.click(saveButton());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Row 3 is longer than 200 characters.');
    expect(field.value).toBe(typed);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toContain(alert.id);
    expect(statuses()).toEqual([]);

    type(field, 'Call me Ada\nshort');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(field.getAttribute('aria-invalid')).toBeNull();
  });

  it('follows a line a chat adds while the draft is untouched', async () => {
    const server = fakeServer('Call me Ada');
    const { client } = show();
    const field = await editor();
    client.setQueryData(aboutMeKey, server.learn('I prefer pnpm'));
    await waitFor(() => expect(field.value).toBe('Call me Ada\nI prefer pnpm'));
    expect(statuses()).toEqual([]);
    expect(saveButton().disabled).toBe(true);
  });

  it('keeps a dirty draft when the saved list changes, and says how to resolve it', async () => {
    const server = fakeServer('Call me Ada');
    const { client } = show();
    const field = await editor();
    type(field, 'Call me Grace');
    client.setQueryData(aboutMeKey, server.learn('I prefer pnpm'));
    await waitFor(() =>
      expect(statuses()).toEqual([
        'Spark learned a line while you were editing. Save keeps it and your changes; Revert shows it now.',
      ]),
    );
    expect(field.value).toBe('Call me Grace');

    fireEvent.click(screen.getByRole('button', { name: 'Revert' }));
    expect(field.value).toBe('Call me Ada\nI prefer pnpm');
    expect(statuses()).toEqual([]);

    type(field, 'Call me Grace');
    client.setQueryData(aboutMeKey, server.learn('British spelling'));
    await waitFor(() => expect(statuses()).toHaveLength(1));
    fireEvent.click(saveButton());
    await waitFor(() => expect(statuses()).toEqual(['Saved']));
    expect(field.value).toBe('Call me Grace');
    expect(server.calls.at(-1)?.body).toEqual({
      text: 'Call me Grace',
      base: 'Call me Ada\nI prefer pnpm',
    });
  });

  it('warns when not every saved line reaches chats', async () => {
    fakeServer('Always use pnpm', { sentChars: 0 });
    show();
    await editor();
    expect(statuses()).toEqual([
      'Some lines are not sent to chats: they don’t fit beside your custom instructions, or look like a secret.',
    ]);
    expect(screen.getByRole('status').querySelector('svg')).toBeTruthy();
  });

  it('shows no controls on a paired device', async () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    show(true);
    expect(await screen.findByText('Memory is on your Mac.')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });

  it('keeps unsaved About me text when the page is left and opened again', async () => {
    const server = fakeServer('I prefer short answers');
    const { client } = show();
    type(await editor(), 'I prefer short answers\nCall me Ada');
    cleanup();
    show(false, client);
    const field = await editor();
    expect(field.value).toBe('I prefer short answers\nCall me Ada');
    fireEvent.click(saveButton());
    await waitFor(() => expect(statuses()).toEqual(['Saved']));
    expect(server.calls.map((call) => call.body)).toEqual([
      { text: 'I prefer short answers\nCall me Ada', base: 'I prefer short answers' },
    ]);
  });

  it('shows About me as saved when the save finishes after the page is left and opened again', async () => {
    fakeServer('I prefer short answers');
    const finish = holdSaves();
    const { client } = show();
    type(await editor(), '- Call me Ada\n');
    fireEvent.click(saveButton());
    cleanup();
    show(false, client);
    expect((await editor()).value).toBe('- Call me Ada\n');
    finish();
    await waitFor(async () => expect((await editor()).value).toBe('Call me Ada'));
    expect(saveButton().disabled).toBe(true);
  });

  it.each([
    ['Revert', () => fireEvent.click(screen.getByRole('button', { name: 'Revert' }))],
    ['typing the old text back', async () => type(await editor(), 'I prefer short answers')],
  ])('shows the saved text, not an unsaved old one, after %s during a save', async (_, undo) => {
    fakeServer('I prefer short answers');
    const finish = holdSaves();
    show();
    type(await editor(), 'Call me Ada');
    fireEvent.click(saveButton());
    await undo();
    expect((await editor()).value).toBe('I prefer short answers');
    finish();
    await waitFor(async () => expect((await editor()).value).toBe('Call me Ada'));
    expect(saveButton().disabled).toBe(true);
  });

  it('keeps text typed during a save as unsaved', async () => {
    const server = fakeServer('I prefer short answers');
    const finish = holdSaves();
    const { client } = show();
    type(await editor(), 'Call me Ada');
    fireEvent.click(saveButton());
    type(await editor(), 'Call me Ada L');
    finish();
    await waitFor(() => expect(server.calls).toHaveLength(1));
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(saveButton().disabled).toBe(false);
    expect((await editor()).value).toBe('Call me Ada L');
    expect(statuses()).not.toContain('Saved');
  });

  it('never asks to forget a line learned during a save that finished after a return', async () => {
    const server = fakeServer('A');
    const quick = globalThis.fetch;
    let finish = () => {};
    const held = new Promise<void>((done) => (finish = done));
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if ((init.method ?? 'GET') === 'GET') return quick(url, init);
      await held;
      await quick(url, init);
      return new Response(JSON.stringify(server.learn('D')), { status: 200 });
    });
    const { client } = show();
    type(await editor(), 'A\nB');
    fireEvent.click(saveButton());
    cleanup();
    show(false, client);
    type(await editor(), 'A\nB\nC');
    finish();
    await screen.findByText(/^Spark learned a line while you were editing/);
    expect((await editor()).value).toBe('A\nB\nC');
    expect(statuses()).not.toContain('Saved');
    fireEvent.click(saveButton());
    await waitFor(() => expect(server.calls).toHaveLength(2));
    expect(server.calls[1]!.body).toEqual({ text: 'A\nB\nC', base: 'A\nB' });
  });
});
