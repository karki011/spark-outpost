// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { phoneKeys } from '../phone/phone-api.ts';
import { createAnalyticsApi } from './analytics-api.ts';
import { MemoryImpactSection } from './MemoryImpactSection.tsx';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const analyticsApi = apiFor(LOCAL_CONNECTION, createAnalyticsApi);

function openSection(remote: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(phoneKeys.session, { remote });
  render(
    <QueryClientProvider client={client}>
      <MemoryImpactSection choice={{ range: '7d', from: '2026-03-01', to: '2026-03-07' }} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('never requests memory impact from a paired session', () => {
  const load = vi.spyOn(analyticsApi, 'memoryImpact');
  openSection(true);
  expect(screen.queryByText('Memory impact')).toBeNull();
  expect(load).not.toHaveBeenCalled();
});

it('can retry a failed comparison and leaves missing measures and undefined changes blank', async () => {
  const metrics = {
    turns: 24,
    observed: 24,
    withMemory: 0,
    meanDurationMs: 3000,
    meanUsd: 0,
    meanContext: null,
    loopRate: 0,
  };
  vi.spyOn(analyticsApi, 'memoryImpact')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({
      firstDay: '2026-03-01',
      sparks: [],
      camps: [],
      providers: [],
      examples: [],
      library: { learned: 3, kept: 1, dismissed: 4, accepted: 2 },
      before: { ...metrics, from: '2026-02-22', to: '2026-02-28', correctionRate: 0.25 },
      after: {
        ...metrics,
        from: '2026-03-01',
        to: '2026-03-07',
        correctionRate: 0.125,
        withMemory: 10,
        meanUsd: 0.4,
      },
    });
  openSection(false);
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  const table = within(await screen.findByRole('table'));
  expect(table.getByRole('row', { name: /Corrected turns/ }).textContent).toContain('-50%');
  expect(table.getByRole('row', { name: /Average cost/ }).textContent).toContain('$0.400—');
  expect(table.getByRole('row', { name: /Average context/ }).textContent).toContain('———');
});
