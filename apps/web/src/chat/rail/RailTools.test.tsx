// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMcpServer } from '@spark-outpost/contracts';
import { RailTools } from './RailTools.tsx';

const CHAT = '7a1f0c1e-6f0e-4d57-9a3e-0d8a53a7b301';

type UserServer = Extract<ChatMcpServer, { kind: 'user' }>;

function server(name: string, id: string, enabled: boolean): UserServer {
  return {
    kind: 'user',
    id,
    name,
    source: 'user',
    transport: 'stdio',
    fingerprint: `${name}-f`,
    enabled,
    via: 'global',
    inherited: enabled,
    changed: false,
    check: null,
  };
}

const SERVERS: UserServer[] = [];

function resetServers() {
  SERVERS.splice(
    0,
    SERVERS.length,
    server('github', '11111111-1111-4111-8111-111111111111', true),
    server('postgres', '22222222-2222-4222-8222-222222222222', false),
  );
}

const sent: unknown[] = [];
const puts = () => sent;

function serve() {
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'PUT' && url.includes('/mcp/servers/')) {
        sent.push(JSON.parse(String(init.body)));
        return json({ servers: [] });
      }
      if (url.endsWith(`/conversations/${CHAT}/mcp`)) return json({ servers: SERVERS });
      if (url.endsWith('/agent-connectors')) return json({ connectors: [] });
      return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
    }),
  );
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RailTools conversationId={CHAT} repos={[]} provider="codex" />
    </QueryClientProvider>,
  );
}

const group = () => screen.findByRole('button', { name: /^MCP servers/ });

beforeEach(() => {
  localStorage.clear();
  resetServers();
  sent.length = 0;
  serve();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the Tools section of the context rail', () => {
  it('shows each group as one closed line with a count', async () => {
    show();
    const mcp = await group();
    expect(mcp.getAttribute('aria-expanded')).toBe('false');
    expect(await screen.findByText('1 of 2 on')).toBeTruthy();
    const body = document.getElementById(mcp.getAttribute('aria-controls')!)!;
    expect(body.hidden).toBe(true);
    expect(screen.queryByRole('switch', { name: 'Use github in this chat' })).toBeNull();
  });

  it('opens a group in place and remembers it for the next rail', async () => {
    show();
    fireEvent.click(await group());
    expect((await group()).getAttribute('aria-expanded')).toBe('true');
    const github = screen.getByRole('switch', { name: 'Use github in this chat' });
    expect(github.getAttribute('aria-describedby')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('spark-outpost.chat-rail.tools-open')!)).toEqual([
      'mcp',
    ]);

    cleanup();
    show();
    expect((await group()).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(await group());
    expect((await group()).getAttribute('aria-expanded')).toBe('false');
    expect(localStorage.getItem('spark-outpost.chat-rail.tools-open')).toBe('[]');
  });

  it('keeps each row to a name, an info button and a switch, with no Off word or Reset', async () => {
    show();
    fireEvent.click(await group());
    const off = await screen.findByRole('switch', { name: 'Use postgres in this chat' });
    const row = off.closest('li')!;
    expect(off.getAttribute('aria-checked')).toBe('false');
    expect(row.textContent).toBe(
      'postgresAdded by you · from the all-chats setting · Not tested yet',
    );
    expect(document.getElementById(off.getAttribute('aria-describedby')!)!.hidden).toBe(true);
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();
    const info = screen.getByRole('button', { name: 'More about postgres' });
    fireEvent.click(info);
    expect(screen.getByRole('tooltip').textContent).toBe(
      'Added by you · from the all-chats setting · Not tested yet',
    );
  });

  it('marks a server set for this chat and names a failed one in the row', async () => {
    SERVERS[1] = { ...server('postgres', SERVERS[1]!.id, false), via: 'chat', inherited: true };
    SERVERS[0] = {
      ...server('github', SERVERS[0]!.id, true),
      check: { ok: false, tools: [], error: 'x', checkedAt: '', fingerprint: 'github-f' },
    };
    show();
    fireEvent.click(await group());
    const row = (name: string) =>
      screen.getByRole('switch', { name: `Use ${name} in this chat` }).closest('li')!;
    await screen.findByRole('switch', { name: 'Use postgres in this chat' });
    expect(row('postgres').dataset.thisChat).toBe('true');
    expect(row('github').dataset.thisChat).toBeUndefined();
    expect(row('github').querySelector('.crail-tool-flag')!.textContent).toBe('Failed');
  });

  it('clears the chat setting when the switch goes back to what the chat inherits', async () => {
    SERVERS[1] = { ...server('postgres', SERVERS[1]!.id, false), via: 'chat', inherited: true };
    show();
    fireEvent.click(await group());
    fireEvent.click(await screen.findByRole('switch', { name: 'Use postgres in this chat' }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).toEqual({ scope: 'chat', scopeId: CHAT, enabled: null });
  });

  it('stores a chat setting when the switch leaves what the chat inherits', async () => {
    show();
    fireEvent.click(await group());
    fireEvent.click(await screen.findByRole('switch', { name: 'Use github in this chat' }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Use postgres in this chat' }));
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()).toEqual([
      { scope: 'chat', scopeId: CHAT, enabled: false },
      { scope: 'chat', scopeId: CHAT, enabled: true, fingerprint: 'postgres-f' },
    ]);
  });

  it('starts closed when the remembered value is unreadable', async () => {
    localStorage.setItem('spark-outpost.chat-rail.tools-open', '{not json');
    show();
    expect((await group()).getAttribute('aria-expanded')).toBe('false');
  });
});
