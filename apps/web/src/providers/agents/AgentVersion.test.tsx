// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentInstall, InstalledAgent } from '@spark-outpost/contracts';
import { installedAgentsKey } from '../../api/agent-installs.ts';
import {
  AGENT_ID,
  CONFIRM,
  agentInstall,
  installPreview,
  savedAgent,
} from './agent-install-fixtures.ts';
import { AgentVersion } from './AgentVersion.tsx';

const INSTALLED: InstalledAgent = {
  agentId: AGENT_ID,
  registryId: 'goose',
  name: 'goose',
  maker: 'Block',
  method: 'download',
  version: '1.63.0',
  state: 'ready',
  updateAvailable: '1.64.0',
  updateNote: null,
  checkedAt: new Date().toISOString(),
  signingTeam: 'ABCDE12345',
  link: null,
};

const failedUpdate = agentInstall({
  kind: 'update',
  version: '1.64.0',
  agentId: AGENT_ID,
  state: 'failed',
  failure: { step: 'testing', reason: 'test_failed', message: 'It didn’t answer.' },
});

function show(
  over: Partial<InstalledAgent> = {},
  installs: AgentInstall[] = [],
  agent = savedAgent(),
) {
  const posts: { path: string; body: unknown }[] = [];
  let held = installs;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    if (url.endsWith('/preview')) return reply(200, installPreview({ version: '1.64.0' }));
    if (init?.method === 'POST') {
      posts.push({ path: url, body: JSON.parse(String(init.body)) });
      const kind = url.endsWith('/reinstall') ? 'reinstall' : 'update';
      held = [agentInstall({ kind, agentId: AGENT_ID })];
      return reply(202, held[0]);
    }
    return reply(200, { installs: held });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AgentVersion agent={agent} installed={{ ...INSTALLED, ...over }} />
    </QueryClientProvider>,
  );
  return { posts, client };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AgentVersion', () => {
  it('updates only after a confirm that says the old version stays until the test passes', async () => {
    const { posts } = show();
    expect(screen.getByText('1.63.0 installed · 1.64.0 in the registry')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Update…' }));
    await screen.findByText('Update goose to 1.64.0?');
    expect(screen.getByText(/keeps 1\.63\.0 until it passes/)).toBeTruthy();
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    await screen.findByRole('progressbar', { name: 'goose download' });
    expect(posts).toEqual([
      {
        path: `/api/custom-agents/${AGENT_ID}/update`,
        body: { confirm: CONFIRM },
      },
    ]);
    expect(screen.queryByRole('button', { name: 'Update…' })).toBeNull();
  });

  it('reinstalls a missing file at once', async () => {
    const { posts } = show({ state: 'missing_file', updateAvailable: null });
    expect(screen.getByText('Missing file')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reinstall 1.63.0' }));
    await screen.findByText('Reinstalling goose 1.63.0');
    await waitFor(() =>
      expect(posts.map((post) => post.path)).toEqual([`/api/custom-agents/${AGENT_ID}/reinstall`]),
    );
  });

  it('says when a reinstalled agent failed its test', async () => {
    const lastTest = { problem: 'cannot_run', message: 'It can’t run here.' } as const;
    const finishedAt = new Date(Date.now() + 60_000).toISOString();
    const done = { kind: 'reinstall', agentId: AGENT_ID, state: 'done', finishedAt } as const;
    show({}, [agentInstall({ ...done, test: lastTest })], savedAgent({ lastTest }));

    const title = 'Reinstalled goose 1.63.0, but its test failed';
    expect(await screen.findByText(title, { selector: 'b' })).toBeTruthy();
    expect(screen.getByText('It can’t run here.')).toBeTruthy();
  });

  it('says why a newer version is not offered', () => {
    const refusal = { code: 'no_checksum', link: 'https://example.com/get' } as const;
    show({ updateAvailable: null, updateNote: { kind: 'refused', version: '1.64.0', refusal } });

    expect(screen.queryByText('Up to date')).toBeNull();
    expect(screen.getByText('Spark can’t install 1.64.0')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Get it from Block' })).toBeTruthy();
  });

  it('links to a missing program and looks for it again', async () => {
    const over = { state: 'missing_program', method: 'npx', updateAvailable: null } as const;
    const { client } = show(over);
    client.setQueryData(installedAgentsKey, { agents: [] });

    expect(screen.getByRole('link', { name: 'Get Node.js' }).getAttribute('href')).toBe(
      'https://nodejs.org/en/download',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Look again' }));
    await waitFor(() => expect(client.getQueryState(installedAgentsKey)?.isInvalidated).toBe(true));
  });

  it('says a failed update changed nothing and offers to try again', async () => {
    show({}, [failedUpdate]);
    expect(await screen.findByText('Couldn’t update goose: stopped while testing it')).toBeTruthy();
    expect(screen.getByText('You still have 1.63.0. Nothing changed.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Update goose to 1.64.0?')).toBeTruthy();
  });
});
