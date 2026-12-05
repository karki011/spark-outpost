// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AboutMeLine, AboutMeView, RemoteSession } from '@spark-outpost/contracts';
import { phoneApi } from '../../phone/phone-api.ts';
import { MemorySection } from './MemorySection.tsx';

const CHAT_ID = '0b0e5f0c-4a55-4a43-9a0b-3f4f6f1f2a01';
const IDS = [
  '7f1c8a52-3a59-4c5e-9d55-0d2b1c4f8a10',
  '7f1c8a52-3a59-4c5e-9d55-0d2b1c4f8a11',
  '7f1c8a52-3a59-4c5e-9d55-0d2b1c4f8a12',
  '7f1c8a52-3a59-4c5e-9d55-0d2b1c4f8a13',
];

function line(index: number, text: string, from: Partial<AboutMeLine> = {}): AboutMeLine {
  return {
    id: IDS[index]!,
    text,
    source: 'you',
    conversationId: null,
    conversationTitle: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...from,
  };
}

interface Call {
  method: string;
  path: string;
  body: unknown;
}

interface Refusal {
  status: number;
  error: string;
}

function fakeServer(start: AboutMeLine[], facts: Partial<AboutMeView> = {}) {
  let lines = start;
  const calls: Call[] = [];
  const refusals: Refusal[] = [];
  const view = (): AboutMeView => {
    const usedChars = lines.reduce((sum, entry) => sum + entry.text.length, 0);
    return { lines, usedChars, maxChars: 1500, sentChars: usedChars, ...facts };
  };
  const answer = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    if (method !== 'GET') calls.push({ method, path: url, body });
    const refusal = method === 'GET' ? undefined : refusals.shift();
    if (refusal) return answer(refusal.status, { error: refusal.error, reason: 'duplicate' });
    const id = /\/api\/about-me\/([^?]+)/.exec(url)?.[1];
    const text = (body as { text?: string } | null)?.text ?? '';
    if (method === 'POST') lines = [...lines, line(lines.length + 1, text)];
    if (method === 'PATCH') {
      lines = lines.map((entry) => (entry.id === id ? { ...entry, text, source: 'you' } : entry));
    }
    if (method === 'DELETE') lines = lines.filter((entry) => entry.id !== id);
    return answer(method === 'POST' ? 201 : 200, view());
  });
  return { calls, refuseNext: (refusal: Refusal) => refusals.push(refusal) };
}

function show(remote = false) {
  vi.spyOn(phoneApi, 'session').mockResolvedValue({ remote } as RemoteSession);
  const onOpenChat = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemorySection onOpenChat={onOpenChat} />
    </QueryClientProvider>,
  );
  return { onOpenChat };
}

const list = () => screen.findByRole('list', { name: 'About me' });
const addField = () => screen.findByRole('textbox', { name: 'Add a line to About me' });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Settings → Memory', () => {
  it('shows the empty state, the meter and adds a line on Enter', async () => {
    const server = fakeServer([]);
    show();
    expect(await screen.findByText(/^Nothing yet\. Say “remember …” or “I prefer …”/)).toBeTruthy();
    expect(screen.getByText('0 of 1,500 characters')).toBeTruthy();
    const field = (await addField()) as HTMLInputElement;
    const add = screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement;
    expect(field.maxLength).toBe(200);
    expect(field.placeholder).toBe('I prefer short answers');
    expect(add.disabled).toBe(true);

    fireEvent.change(field, { target: { value: 'Run `pnpm check` first' } });
    expect(screen.getByText('22 of 200')).toBeTruthy();
    fireEvent.submit(field.closest('form')!);

    const row = within(await list()).getByRole('listitem');
    expect(row.querySelector('code')?.textContent).toBe('pnpm check');
    expect(within(row).getByText('You wrote this')).toBeTruthy();
    expect(server.calls).toEqual([
      { method: 'POST', path: '/api/about-me', body: { text: 'Run `pnpm check` first' } },
    ]);
    await waitFor(() => expect(field.value).toBe(''));
    expect(screen.getByText('22 of 1,500 characters')).toBeTruthy();
  });

  it('shows the server’s refusal as an alert and keeps the text', async () => {
    const server = fakeServer([line(0, 'I prefer short answers')]);
    show();
    const field = (await addField()) as HTMLInputElement;
    server.refuseNext({ status: 409, error: 'About me already has this line.' });
    fireEvent.change(field, { target: { value: 'I prefer short answers' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('About me already has this line.');
    expect(field.value).toBe('I prefer short answers');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(field, { target: { value: 'I prefer short answers.' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says where a line came from and opens its chat', async () => {
    fakeServer([
      line(0, 'Always use pnpm', {
        source: 'chat',
        conversationId: CHAT_ID,
        conversationTitle: 'Set up the repo',
      }),
      line(1, 'British spelling', { source: 'chat' }),
    ]);
    const { onOpenChat } = show();
    const rows = within(await list()).getAllByRole('listitem');
    fireEvent.click(
      within(rows[0]!).getByRole('button', { name: 'From the chat “Set up the repo”' }),
    );
    expect(onOpenChat).toHaveBeenCalledWith(CHAT_ID);
    expect(within(rows[1]!).getByText('From a chat')).toBeTruthy();
    expect(within(rows[1]!).queryByRole('button', { name: /^From/ })).toBeNull();
  });

  it('edits a line: Enter saves, Esc cancels, and focus returns to Edit', async () => {
    const server = fakeServer([line(0, 'Always use pnpm')]);
    show();
    const edit = () => screen.getByRole('button', { name: 'Edit “Always use pnpm”' });
    await list();

    fireEvent.click(edit());
    const field = screen.getByRole('textbox', { name: 'Edit “Always use pnpm”' });
    expect((field as HTMLInputElement).value).toBe('Always use pnpm');
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: 'Never use pnpm' } });
    const escape = fireEvent.keyDown(field, { key: 'Escape' });
    expect(escape).toBe(false);
    expect(screen.queryByRole('textbox', { name: /^Edit/ })).toBeNull();
    expect(document.activeElement).toBe(edit());
    expect(server.calls).toEqual([]);

    fireEvent.click(edit());
    const again = screen.getByRole('textbox', { name: 'Edit “Always use pnpm”' });
    fireEvent.change(again, { target: { value: 'Always use **pnpm**' } });
    fireEvent.submit(again.closest('form')!);
    const saved = await screen.findByRole('button', { name: 'Edit “Always use **pnpm**”' });
    expect(server.calls).toEqual([
      { method: 'PATCH', path: `/api/about-me/${IDS[0]}`, body: { text: 'Always use **pnpm**' } },
    ]);
    await waitFor(() => expect(document.activeElement).toBe(saved));
    expect((await list()).querySelector('strong')?.textContent).toBe('pnpm');
  });

  it('removes at once with forget, then Undo adds the same text back', async () => {
    const server = fakeServer([line(0, 'Always use pnpm'), line(1, 'British spelling')]);
    show();
    await list();
    fireEvent.click(screen.getByRole('button', { name: 'Remove “Always use pnpm”' }));

    const undo = await screen.findByRole('button', { name: 'Undo' });
    const rows = within(await list()).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('Removed. Spark won’t learn this again from a chat.');
    expect(document.activeElement).toBe(undo);
    expect(server.calls).toEqual([
      { method: 'DELETE', path: `/api/about-me/${IDS[0]}?forget=true`, body: null },
    ]);

    fireEvent.click(undo);
    const back = await screen.findByRole('button', { name: 'Edit “Always use pnpm”' });
    expect(server.calls[1]).toEqual({
      method: 'POST',
      path: '/api/about-me',
      body: { text: 'Always use pnpm' },
    });
    expect(screen.queryByText(/^Removed\./)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(back));
  });

  it('drops the removed notice on the next action', async () => {
    fakeServer([line(0, 'Always use pnpm'), line(1, 'British spelling')]);
    show();
    await list();
    fireEvent.click(screen.getByRole('button', { name: 'Remove “Always use pnpm”' }));
    await screen.findByRole('button', { name: 'Undo' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit “British spelling”' }));
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('warns with words when About me is full or not all of it is sent', async () => {
    fakeServer([line(0, 'Always use pnpm')], { usedChars: 1500, sentChars: 900 });
    show();
    await list();
    expect(screen.getByText('1,500 of 1,500 characters')).toBeTruthy();
    const warnings = screen.getAllByRole('status').map((status) => status.textContent);
    expect(warnings).toEqual([
      'About me is full. Remove or merge lines to add more.',
      'Some lines are not sent to chats: they don’t fit beside your custom instructions, or look like a secret.',
    ]);
    expect(screen.getAllByRole('status')[0]!.querySelector('svg')).toBeTruthy();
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
});
