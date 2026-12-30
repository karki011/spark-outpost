// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { createDiffApi, diffKeys } from '../diff/diff-api.ts';
import { ChangesPane } from './ChangesPane.tsx';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const diffApi = apiFor(LOCAL_CONNECTION, createDiffApi);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const file = {
  runId: 'r1',
  repo: 'web',
  path: 'src/app.ts',
  change: 'modified',
  added: 1,
  removed: 0,
  shown: 'text',
} as const;
function summary(version: string, files: number) {
  return {
    version,
    files: 1,
    added: 2,
    removed: 0,
    top: [file, { ...file, runId: 'r2' }],
    runs: ['r1', 'r2'].map((runId) => ({ runId, revertedAt: null, files, added: 1, removed: 0 })),
  };
}

function mount(files: number) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(diffKeys.summary('task'), summary('one', files));
  render(
    <QueryClientProvider client={client}>
      <ChangesPane remote taskId="task" conversationId="chat" runs={[]} />
    </QueryClientProvider>,
  );
  return client;
}

it('shows both runs for one net file without querying PRs on paired devices', () => {
  const client = mount(1);
  expect(screen.getAllByRole('button', { name: /Open the diff of .*app.ts/ })).toHaveLength(2);
  expect(client.isFetching()).toBe(0);
});

it('keeps folder state and search focus through revisions and distinguishes identical paths', async () => {
  const load = vi.spyOn(diffApi, 'page').mockImplementation(async (_, params) => ({
    files: [file, { ...file, repo: 'api' }],
    version: params.version ?? '',
    total: 201,
    offset: 0,
    folders: [
      { repo: 'web', path: 'src', count: 200, start: 0 },
      { repo: 'api', path: 'src', count: 1, start: 200 },
    ],
  }));
  const client = mount(101);
  const folder = await screen.findByRole('button', { name: /web .*1 of 200/ });
  fireEvent.click(folder);
  client.setQueryData(diffKeys.summary('task'), summary('two', 101));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  expect(folder.getAttribute('aria-expanded')).toBe('true');
  const search = screen.getByRole('searchbox');
  search.focus();
  fireEvent.change(search, { target: { value: 'app' } });
  await screen.findByRole('button', { name: 'Open the diff of api / src/app.ts' });
  client.setQueryData(diffKeys.summary('task'), summary('three', 1));
  await waitFor(() =>
    expect(load.mock.calls.at(-1)?.[1]).toMatchObject({ version: 'three', q: 'app' }),
  );
  expect(document.activeElement).toBe(search);
  expect(screen.getByDisplayValue('app')).toBe(search);
});
