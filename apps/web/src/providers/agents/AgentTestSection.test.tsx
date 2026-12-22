// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CustomAgent } from '@spark-outpost/contracts';
import { useCustomAgents } from '../../api/custom-agents.ts';
import { AGENT_ID, savedAgent } from './agent-install-fixtures.ts';
import { AgentTestSection } from './AgentTestSection.tsx';
import { useAgentActions } from './use-agent-actions.ts';

const EMPTY_PROBE = {
  ...savedAgent().probe!,
  models: [],
  current: { model: null, mode: null, effort: null },
};
const signedOut = savedAgent({
  probe: { ...EMPTY_PROBE, auth: [{ id: 'browser', name: 'Sign in with Acme', type: 'agent' }] },
  lastTest: { problem: 'needs_sign_in', message: 'Sign in to goose to use it.' },
});

let saved: CustomAgent;
let posts: string[];
let finishSignIn: (agent: CustomAgent) => void;

function Section() {
  const [agent] = useCustomAgents().agents;
  const actions = useAgentActions(agent ?? null, () => undefined);
  return agent ? <AgentTestSection agent={agent} actions={actions} onStartChat={vi.fn()} /> : null;
}

function show(agent: CustomAgent) {
  saved = agent;
  posts = [];
  const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return reply({ agents: [saved] });
    posts.push(`${url} ${String(init.body)}`);
    if (url.endsWith('/cancel')) return new Response(null, { status: 204 });
    return new Promise<Response>((resolve) => {
      finishSignIn = (next) => {
        saved = next;
        resolve(reply({ ok: true, problem: null, message: 'Ready.', agent: next }));
      };
    });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Section />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AgentTestSection', () => {
  it('signs in through the agent itself and then offers a chat', async () => {
    show(signedOut);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with Acme' }));
    await screen.findByText(/Signing in to goose/);
    expect(posts).toEqual([
      `/api/custom-agents/${AGENT_ID}/authenticate ${JSON.stringify({ methodId: 'browser' })}`,
    ]);
    finishSignIn(savedAgent());
    expect(await screen.findByRole('button', { name: 'Start a chat' })).toBeTruthy();
  });

  it('cancels a sign-in and offers it again', async () => {
    show(signedOut);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with Acme' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('button', { name: 'Sign in with Acme' })).toBeTruthy();
    await waitFor(() => expect(posts.at(-1)).toContain('/authenticate/cancel'));
  });

  it('shows the saved reason of a failed test, not the older good one', async () => {
    show(savedAgent({ lastTest: { problem: 'not_acp', message: 'It didn’t speak ACP.' } }));
    expect(await screen.findByText('It didn’t speak ACP.')).toBeTruthy();
    expect(screen.queryByText('Started and answered ACP')).toBeNull();
    expect(screen.queryByText('Not tested yet.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start a chat' })).toBeNull();
  });

  it('offers a chat with an agent that reports nothing to choose, even if it lists a sign-in', async () => {
    show(savedAgent({ probe: { ...EMPTY_PROBE, auth: signedOut.probe!.auth } }));
    expect(await screen.findByText(/Lists no models or modes/)).toBeTruthy();
    expect(screen.queryByText('Needs sign-in.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Start a chat' })).toBeTruthy();
  });
});
