// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import type { Project } from '@spark-outpost/contracts';
import { ProjectCheckRecipe } from './ProjectCheckRecipe.tsx';

const PROJECT: Project = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'app',
  rootPath: '/work/app',
  displayPath: '~/work/app',
  createdAt: '2026-09-30T00:00:00.000Z',
  commandAllowlist: [],
  checkRecipe: 'Run pnpm test.',
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function server() {
  const bodies: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const change = JSON.parse(String(init?.body ?? '{}')) as Partial<Project>;
      bodies.push(change);
      return new Response(JSON.stringify({ ...PROJECT, ...change }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return bodies;
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ProjectCheckRecipe project={PROJECT} />
    </QueryClientProvider>,
  );
}

it('saves the typed recipe and only offers Save after a change', async () => {
  const bodies = server();
  show();
  const field = screen.getByLabelText('How to check work');
  expect((field as HTMLTextAreaElement).value).toBe('Run pnpm test.');
  const save = screen.getByRole('button', { name: 'Save' });
  expect((save as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(field, { target: { value: 'Run pnpm check and show a screenshot.' } });
  expect((save as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(save);
  await vi.waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0]).toEqual({ checkRecipe: 'Run pnpm check and show a screenshot.' });
});
