// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentInstall, RegistryAgent, RegistryAgentList } from '@spark-outpost/contracts';
import { installedAgentsKey } from '../../api/agent-installs.ts';
import {
  AGENT_ID,
  CONFIRM,
  agentInstall,
  installPreview,
  registryAgent,
  savedAgent,
  SHA,
} from './agent-install-fixtures.ts';
import { AddAgent } from './AddAgent.tsx';

interface FakeServer {
  list: RegistryAgentList;
  installs: AgentInstall[];
  saved: boolean;
  installStatus: number;
  posts: { path: string; body: unknown }[];
}

let server: FakeServer;

function listed(agents: RegistryAgent[], state: RegistryAgentList['state'] = 'ok') {
  return { state, fetchedAt: '2026-12-21T10:00:00.000Z', agents };
}

function answer(path: string, method: string, body: unknown): [number, unknown] {
  if (method === 'POST') server.posts.push({ path, body });
  if (path.endsWith('/registry')) return [200, server.list];
  if (path.endsWith('/registry/refresh')) {
    server.list = listed([registryAgent()]);
    return [200, server.list];
  }
  if (path.endsWith('/preview')) return [200, installPreview()];
  if (path.endsWith('/install')) {
    if (server.installStatus !== 202) return [server.installStatus, { error: 'It changed.' }];
    server.installs = [agentInstall()];
    return [202, server.installs[0]];
  }
  if (path.endsWith('/cancel')) {
    server.installs = [agentInstall({ state: 'cancelled' })];
    return [200, server.installs[0]];
  }
  if (path.endsWith('/installs')) return [200, { installs: server.installs }];
  if (path.endsWith('/custom-agents')) return [200, { agents: server.saved ? [savedAgent()] : [] }];
  return [404, { error: 'Not found.' }];
}

beforeEach(() => {
  server = {
    list: listed([registryAgent()]),
    installs: [],
    saved: false,
    installStatus: 202,
    posts: [],
  };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const sent: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    const [status, body] = answer(url, init?.method ?? 'GET', sent);
    return new Response(JSON.stringify(body), { status });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(onStartChat = vi.fn(), onOpenAgent = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AddAgent
        commandForm={<p>Command form</p>}
        onOpenAgent={onOpenAgent}
        onStartChat={onStartChat}
      />
    </QueryClientProvider>,
  );
  return { client, onStartChat, onOpenAgent };
}

const installButton = () => screen.findByRole('button', { name: 'Install… goose' });

async function openConfirm() {
  fireEvent.click(await installButton());
  await screen.findByText('Install goose 1.63.0?');
  return screen.getByRole('group', { name: 'Install goose' });
}

describe('AddAgent', () => {
  it('opens on the registry and moves between the tabs with the arrow keys', async () => {
    show();
    const registry = screen.getByRole('tab', { name: 'From the registry' });
    expect(registry.getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByText('Command form')).toBeNull();
    fireEvent.keyDown(registry, { key: 'ArrowRight' });
    expect(document.activeElement?.textContent).toContain('Your own command');
    expect(screen.getByText('Command form')).toBeTruthy();
  });

  it('confirms with the full facts before anything is sent, then shows progress', async () => {
    show();
    const panel = await openConfirm();
    expect(document.activeElement).toBe(panel);
    for (const text of [SHA, 'downloads.example.com', '50.0 MB', 'goose acp']) {
      expect(within(panel).getByText(text)).toBeTruthy();
    }
    expect(server.posts).toEqual([]);

    fireEvent.click(within(panel).getByRole('button', { name: 'Install' }));
    await screen.findByRole('progressbar', { name: 'goose download' });
    expect(server.posts).toEqual([
      {
        path: '/api/custom-agents/registry/goose/install',
        body: { confirm: CONFIRM, icon: null },
      },
    ]);
    expect(within(panel).getByRole('status').textContent).toBe('Downloading');

    fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    expect(await installButton()).toBeTruthy();
  });

  it('closes only the confirm on Escape and gives focus back', async () => {
    show();
    const panel = await openConfirm();
    panel.querySelector('button')!.focus();
    expect(fireEvent.keyDown(document.activeElement!, { key: 'Escape' })).toBe(false);
    await waitFor(() => expect(screen.queryByText('Install goose 1.63.0?')).toBeNull());
    expect(document.activeElement).toBe(await installButton());
  });

  it('keeps the confirm open with the reason when the registry changed', async () => {
    server.installStatus = 409;
    show();
    const panel = await openConfirm();
    fireEvent.click(within(panel).getByRole('button', { name: 'Install' }));
    expect((await within(panel).findByRole('alert')).textContent).toBe('It changed.');
  });

  it('picks up an install that was already running and ends at Start a chat', async () => {
    server.installs = [agentInstall({ state: 'testing' })];
    const { onStartChat } = show();
    await screen.findByText('Installing goose 1.63.0');

    server.saved = true;
    server.list = listed([
      registryAgent({ installed: { agentId: AGENT_ID, version: '1.63.0', updateAvailable: null } }),
    ]);
    server.installs = [
      agentInstall({
        state: 'done',
        agentId: AGENT_ID,
        test: { problem: null, message: 'Started.' },
        finishedAt: new Date(Date.now() + 1000).toISOString(),
      }),
    ];
    fireEvent.click(await screen.findByRole('button', { name: 'Start a chat' }, { timeout: 4000 }));
    await waitFor(() => expect(onStartChat).toHaveBeenCalledWith(AGENT_ID));
    expect(screen.getByRole('button', { name: 'Open goose' })).toBeTruthy();
  });

  it('gives a reason and an https link, and no button, when there is no checksum', async () => {
    server.list = listed([
      registryAgent({
        method: null,
        refusal: { code: 'no_checksum', link: 'https://example.com/get' },
      }),
    ]);
    show();
    expect(await screen.findByText('No checksum')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Get it from Block' });
    expect(link.getAttribute('href')).toBe('https://example.com/get');
    expect(link.getAttribute('rel')).toBe('noreferrer');
    expect(screen.queryByRole('button', { name: /^Install/ })).toBeNull();
  });

  it('says why a newer version of an installed agent can’t be installed', async () => {
    const installed = { agentId: AGENT_ID, version: '1.62.0', updateAvailable: null };
    const refusal = { code: 'no_checksum', link: null } as const;
    server.list = listed([registryAgent({ installed, method: null, refusal })]);
    show();
    expect(await screen.findByText('1.62.0 installed')).toBeTruthy();
    expect(screen.getByText(/lists no checksum for this download/)).toBeTruthy();
  });

  it('shows registry text as text', async () => {
    server.list = listed([registryAgent({ description: '<img src=x onerror=alert(1)>' })]);
    show();
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });

  it('makes an agent’s page look again once the list has marked updates', async () => {
    const installed = { agentId: AGENT_ID, version: '1.63.0', updateAvailable: '1.64.0' };
    server.list = listed([registryAgent({ installed })]);
    const { client } = show();
    client.setQueryData(installedAgentsKey, { agents: [] });
    await screen.findByText('Update to 1.64.0');
    await waitFor(() => expect(client.getQueryState(installedAgentsKey)?.isInvalidated).toBe(true));
  });

  it('searches, says when nothing matches and clears', async () => {
    show();
    const search = await screen.findByRole('searchbox', { name: 'Search agents' });
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText(/No agent matches “zzz”/)).toBeTruthy();
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(await installButton()).toBeTruthy();
  });

  it('offers Try again when the registry never loaded, and a note when it is old', async () => {
    server.list = listed([], 'unavailable');
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await installButton()).toBeTruthy();
    cleanup();
    server.list = listed([registryAgent()], 'stale');
    show();
    expect(await screen.findByText(/may be out of date/)).toBeTruthy();
    expect(await installButton()).toBeTruthy();
  });
});
