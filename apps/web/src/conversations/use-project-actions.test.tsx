// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@spark-outpost/contracts';
import { projectKeys, createProjectsApi } from '../api/projects.ts';
import { useProjectActions } from './use-project-actions.ts';
import type { Toaster } from './use-toast.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const projectsApi = apiFor(LOCAL_CONNECTION, createProjectsApi);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SHOP = { id: 'shop', campConversationId: null, campLeaderTeammateId: 'juniper' } as Project;

function setUp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData<Project[]>(projectKeys.all, [SHOP]);
  const toaster = { show: vi.fn() } as unknown as Toaster;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useProjectActions(toaster, vi.fn()), { wrapper });
  const leader = () => client.getQueryData<Project[]>(projectKeys.all)![0]!.campLeaderTeammateId;
  return { actions: result.current, leader, toaster };
}

describe('changing a camp’s leader', () => {
  it('puts the earlier leader back when the change is refused', async () => {
    vi.spyOn(projectsApi, 'setCampLeader').mockRejectedValue(new Error('Offline'));
    const { actions, leader, toaster } = setUp();

    act(() => actions.lead(SHOP, 'pip'));
    expect(leader()).toBe('pip');

    await waitFor(() => expect(toaster.show).toHaveBeenCalledWith({ text: 'Offline' }));
    expect(leader()).toBe('juniper');
  });

  it('leaves a newer pick alone when an older change fails', async () => {
    let failFirst: (error: Error) => void = () => {};
    vi.spyOn(projectsApi, 'setCampLeader')
      .mockImplementationOnce(() => new Promise((_, reject) => (failFirst = reject)))
      .mockImplementation(() => new Promise(() => {}));
    const { actions, leader, toaster } = setUp();

    act(() => actions.lead(SHOP, 'pip'));
    act(() => actions.lead({ ...SHOP, campLeaderTeammateId: 'pip' }, 'cedar'));
    failFirst(new Error('Offline'));

    await waitFor(() => expect(toaster.show).toHaveBeenCalled());
    expect(leader()).toBe('cedar');
  });
});
