// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { faceFromName } from '@spark-outpost/contracts';
import { createApi } from '../api/client.ts';
import { setupKey } from '../api/setup.ts';
import { customAgentsKey } from '../api/custom-agents.ts';
import type { CrewSpark } from './spark-lookup.ts';
import { defaultTriggers } from './triggers-model.ts';
import { MoreSettings } from './WhenSide.tsx';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const api = apiFor(LOCAL_CONNECTION, createApi);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const pip: CrewSpark = {
  id: '3f0c5a52-6f5e-4c0e-9a39-0e5a4a3d7c01',
  name: 'Pip',
  role: 'Reviewer',
  face: faceFromName('Pip'),
  provider: 'claude',
  model: 'ghost-7',
  effort: null,
  agentMode: null,
};

function readyClient(): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(setupKey, {
    providers: [{ id: 'claude', name: 'Claude', connection: { method: 'cli' } }],
  });
  client.setQueryData(customAgentsKey, []);
  return client;
}

describe('the agents a workflow’s Sparks use', () => {
  it('names a Spark’s model by its display name when its mode comes from the chat', async () => {
    vi.spyOn(api, 'getCapabilities').mockResolvedValue({
      models: [{ id: 'ghost-7', label: 'Ghost Seven' }],
      modes: [],
    } as unknown as Awaited<ReturnType<typeof api.getCapabilities>>);
    const client = readyClient();
    const triggers = { ...defaultTriggers(), debounceMinutes: '0' };
    render(
      <QueryClientProvider client={client}>
        <MoreSettings
          steps={[{ id: 'review', sparkId: pip.id }]}
          sparkById={new Map([[pip.id, pip]])}
          triggers={triggers}
          onTriggers={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/Claude · Ghost Seven · Mode from the chat/)).toBeTruthy();
  });

  it('shows each step’s resolved agent and where it came from, workflow and step layers included', async () => {
    vi.spyOn(api, 'getCapabilities').mockResolvedValue({
      models: [
        { id: 'ghost-7', label: 'Ghost Seven' },
        { id: 'ghost-9', label: 'Ghost Nine' },
      ],
      modes: [{ id: 'plan', label: 'Plan' }],
    } as unknown as Awaited<ReturnType<typeof api.getCapabilities>>);
    const client = readyClient();
    render(
      <QueryClientProvider client={client}>
        <MoreSettings
          steps={[
            { id: 'one', sparkId: pip.id },
            {
              id: 'two',
              sparkId: pip.id,
              agents: [
                { from: 'step', agent: { agentMode: 'plan' } },
                { from: 'workflow', agent: { model: 'ghost-9' } },
              ],
            },
          ]}
          labels={
            new Map([
              ['one', 'Pip'],
              ['two', 'Pip 2'],
            ])
          }
          sparkById={new Map([[pip.id, pip]])}
          triggers={{ ...defaultTriggers(), debounceMinutes: '0' }}
          onTriggers={vi.fn()}
        />
      </QueryClientProvider>,
    );

    const second = (await screen.findByText('Pip 2')).parentElement!;
    expect(await within(second).findByText(/Claude · Ghost Nine · Plan mode/)).toBeTruthy();
    expect(within(second).getByText('Workflow default')).toBeTruthy();
    expect(within(second).getByText('Mode: step override')).toBeTruthy();
    const first = screen.getByText('Pip').parentElement!;
    expect(within(first).getByText('Spark’s own')).toBeTruthy();
    expect(within(first).queryByText(/^Mode:/)).toBeNull();
    expect(
      screen.getByText(
        'Steps not on the chat’s settings: Pip (Spark’s own) and Pip 2 (workflow default; mode: step override)',
      ),
    ).toBeTruthy();
  });

  it('names the tier a step picks when it sets no model', async () => {
    vi.spyOn(api, 'getCapabilities').mockResolvedValue({
      models: [],
      modes: [],
    } as unknown as Awaited<ReturnType<typeof api.getCapabilities>>);
    const client = readyClient();
    render(
      <QueryClientProvider client={client}>
        <MoreSettings
          steps={[
            {
              id: 'one',
              sparkId: pip.id,
              agents: [{ from: 'step', agent: { provider: 'claude', tier: 'heavy' } }],
            },
          ]}
          labels={new Map([['one', 'Pip']])}
          sparkById={new Map([[pip.id, pip]])}
          triggers={{ ...defaultTriggers(), debounceMinutes: '0' }}
          onTriggers={vi.fn()}
        />
      </QueryClientProvider>,
    );

    const row = screen.getByText('Pip').parentElement!;
    expect(await within(row).findByText(/Claude · Heavy · Mode from the chat/)).toBeTruthy();
  });
});
