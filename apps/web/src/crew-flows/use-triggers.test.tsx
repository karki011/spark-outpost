// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { workflowTriggersSchema, type WorkflowTriggersView } from '@spark-outpost/contracts';
import { teammateKeys } from '../teammates/teammates-api.ts';
import { triggersApi } from './triggers-api.ts';
import { useSaveTriggers } from './use-triggers.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('saving a workflow’s triggers refreshes the Sparks, whose found badge follows quiet reporting', async () => {
  const triggers = workflowTriggersSchema.parse({});
  vi.spyOn(triggersApi, 'save').mockResolvedValue({ triggers } as WorkflowTriggersView);
  const client = new QueryClient();
  client.setQueryData(teammateKeys.all, { teammates: [] });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useSaveTriggers('morning-check'), { wrapper });

  await act(() => result.current.mutateAsync(triggers));

  expect(client.getQueryState(teammateKeys.all)?.isInvalidated).toBe(true);
});
