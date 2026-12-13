// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import type { TeammateList, TeammateView } from '@spark-outpost/contracts';
import { teammateKeys } from '../teammates/teammates-api.ts';
import { SparksPage } from './SparksPage.tsx';
import { fakeServer, sparkView, usage, work } from './spark-test-support.ts';

vi.mock('./BuilderDock.tsx', () => ({ BuilderDock: () => null }));
vi.mock('./BuilderDrafts.tsx', () => ({ BuilderDrafts: () => null }));
vi.mock('./ongoing-builder.ts', () => ({ useOngoingBuilder: () => () => {} }));
vi.mock('./WorkflowsTab.tsx', () => ({
  useWorkflowCount: () => null,
  WorkflowsTab: () => null,
  RunsTab: () => null,
}));

const pip = sparkView('Pip');
const wren = sparkView('Wren', { role: 'Docs writer' });

function crew(count: number): TeammateView[] {
  return Array.from({ length: count }, (_, index) =>
    sparkView(`Spark ${index}`, {
      id: sparkView(`S${index}`).id.replace(/.$/, String(index % 10)),
    }),
  );
}

function serve(teammates: TeammateView[]) {
  const list: TeammateList = { teammates, starters: [], defaultTeammateId: null };
  const routes: Record<string, unknown> = { 'GET /api/teammates': list };
  for (const spark of teammates) routes[`GET /api/teammates/${spark.id}/usage`] = usage();
  return fakeServer(routes);
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SparksPage />
    </QueryClientProvider>,
  );
  return client;
}

const card = (name: string) =>
  screen.findByRole('button', { name: new RegExp(`^Open ${name}\\.`) });
const tab = (name: string) => screen.getByRole('tab', { name: new RegExp(`^${name}`) });
const body = () => document.querySelector<HTMLElement>('.spk-body')!;
const back = () => fireEvent.click(screen.getByRole('button', { name: 'All Sparks' }));

async function openSpark(name: string) {
  fireEvent.click(await card(name));
  await screen.findByRole('heading', { level: 1, name });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('the Sparks list loads with one request and asks for no Spark’s usage', async () => {
  const sparks = [pip, wren, ...crew(8)];
  const server = serve(sparks);
  show();

  await card('Pip');
  await card('Spark 7');
  expect(server.count('/api/teammates')).toBe(1);
  expect(server.count(/\/usage$/)).toBe(0);

  await openSpark('Pip');
  await waitFor(() => expect(server.count(`/api/teammates/${pip.id}/usage`)).toBe(1));
  expect(server.count(/\/usage$/)).toBe(1);
});

it('switching between Sparks keeps each one’s tab and scroll, and going back focuses its card', async () => {
  serve([pip, wren]);
  show();

  await openSpark('Pip');
  fireEvent.click(tab('Activity'));
  body().scrollTop = 120;
  back();
  expect(document.activeElement).toBe(await card('Pip'));

  await openSpark('Wren');
  expect(tab('Setup').getAttribute('aria-selected')).toBe('true');
  expect(body().scrollTop).toBe(0);
  back();
  expect(document.activeElement).toBe(await card('Wren'));

  await openSpark('Pip');
  expect(tab('Activity').getAttribute('aria-selected')).toBe('true');
  expect(body().scrollTop).toBe(120);
});

it('switching between Sparks keeps an unsaved name', async () => {
  serve([pip, wren]);
  show();

  await openSpark('Pip');
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Pippin' } });
  back();
  await openSpark('Wren');
  expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Wren');
  back();

  await openSpark('Pip');
  expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Pippin');
});

it('a live update changes the open Spark in place, keeping the typed text, the caret and focus', async () => {
  serve([pip, wren]);
  const client = show();

  await openSpark('Pip');
  const name = screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
  const panel = screen.getByRole('tabpanel', { name: 'Setup' });
  name.focus();
  fireEvent.change(name, { target: { value: 'Pip the second' } });
  name.setSelectionRange(3, 3);
  expect(screen.getByText('Idle')).toBeTruthy();

  act(() => {
    client.setQueryData<TeammateList>(teammateKeys.all, (list) => ({
      ...list!,
      teammates: list!.teammates.map((spark) =>
        spark.id === pip.id
          ? { ...spark, state: 'working', running: 2, workingIn: [work(1), work(2)] }
          : spark,
      ),
    }));
  });

  expect(await screen.findByText('Working · 2 running')).toBeTruthy();
  expect(screen.getByText('I’m working in 2 places.')).toBeTruthy();
  expect(screen.getByRole('textbox', { name: 'Name' })).toBe(name);
  expect(screen.getByRole('tabpanel', { name: 'Setup' })).toBe(panel);
  expect(name.value).toBe('Pip the second');
  expect(name.selectionStart).toBe(3);
  expect(document.activeElement).toBe(name);
  expect(tab('Activity').textContent).toContain('2');
});

it('See where opens the Activity tab on the list of places', async () => {
  serve([sparkView('Pip', { state: 'working', running: 1, workingIn: [work(1)] })]);
  show();

  await openSpark('Pip');
  fireEvent.click(screen.getByRole('button', { name: /^See where/ }));

  expect(tab('Activity').getAttribute('aria-selected')).toBe('true');
  expect(screen.getByRole('button', { name: 'Open the chat Chat 1' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^See where/ })).toBeNull();
});
