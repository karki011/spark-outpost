// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { faceFromName } from '@spark-outpost/contracts';
import { api } from '../api/client.ts';
import type { CrewSpark } from './spark-lookup.ts';
import { defaultTriggers } from './triggers-model.ts';
import { MoreSettings } from './WhenSide.tsx';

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

describe('the agents a workflow’s Sparks use', () => {
  it('names a Spark’s model by its display name when its mode comes from the chat', async () => {
    vi.spyOn(api, 'getCapabilities').mockResolvedValue({
      models: [{ id: 'ghost-7', label: 'Ghost Seven' }],
      modes: [],
    } as unknown as Awaited<ReturnType<typeof api.getCapabilities>>);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const triggers = { ...defaultTriggers(), debounceMinutes: '0' };
    render(
      <QueryClientProvider client={client}>
        <MoreSettings
          steps={[{ sparkId: pip.id }]}
          sparkById={new Map([[pip.id, pip]])}
          triggers={triggers}
          onTriggers={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/Claude · Ghost Seven · Mode from the chat/)).toBeTruthy();
  });
});
