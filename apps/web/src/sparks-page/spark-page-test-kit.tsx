import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TeammateList, TeammateView } from '@spark-outpost/contracts';
import { SparksPage } from './SparksPage.tsx';
import { fakeServer, sparkView, usage } from './spark-test-support.ts';

export const pip = sparkView('Pip');
export const wren = sparkView('Wren', { role: 'Docs writer' });

const LIST = 'GET /api/teammates';

let served: { server: ReturnType<typeof fakeServer>; list: TeammateList } | null = null;

export function serve(teammates: TeammateView[]) {
  const list: TeammateList = { teammates, starters: [], defaultTeammateId: null };
  const routes: Record<string, unknown> = { [LIST]: list };
  for (const spark of teammates) routes[`GET /api/teammates/${spark.id}/usage`] = usage();
  const server = fakeServer(routes);
  served = { server, list };
  return server;
}

export function changeServed(change: (list: TeammateList) => TeammateList): void {
  if (!served) return;
  served.list = change(served.list);
  served.server.routes.set(LIST, served.list);
}

export function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SparksPage />
    </QueryClientProvider>,
  );
  return client;
}

export const card = (name: string) =>
  screen.findByRole('button', { name: new RegExp(`^Open ${name}\\.`) });
export const body = () => document.querySelector<HTMLElement>('.spk-body')!;
export const back = () => fireEvent.click(screen.getByRole('button', { name: 'All Sparks' }));
export const more = (name: string) => screen.getByRole('button', { name: `More for ${name}` });
export const editor = (label: string) => screen.getByRole('region', { name: label });

export async function openEditor(name: string, label: string) {
  fireEvent.click(more(name));
  fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${label}`) }));
  return screen.findByRole('region', { name: label });
}

export function backToSpark(name: string) {
  fireEvent.click(screen.getByRole('button', { name: `Back to ${name}` }));
}

export async function openSetup(name: string) {
  await openSpark(name);
  await openEditor(name, 'Setup');
}

export async function openSpark(name: string) {
  fireEvent.click(await card(name));
  await screen.findByRole('heading', { level: 1, name });
}
