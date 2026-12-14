// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import type { RemoteSession, TeammateList, TeammateView } from '@spark-outpost/contracts';
import { phoneApi } from '../phone/phone-api.ts';
import { teammateKeys } from '../teammates/teammates-api.ts';
import { forgetIdentityEdits } from './identity-drafts.ts';
import type * as SparkFilesModule from './SparkFiles.tsx';
import { SparksPage } from './SparksPage.tsx';
import { openSparkMemory, openSparksPage } from './sparks-route.ts';
import { fakeServer, sparkView, usage, work } from './spark-test-support.ts';

vi.mock('./SparkFiles.tsx', async (original) => ({
  ...(await original<typeof SparkFilesModule>()),
  SparkFiles: ({ sparkName, start }: { sparkName: string; start?: unknown }) => (
    <p data-testid="files">
      {sparkName} {JSON.stringify(start ?? null)}
    </p>
  ),
}));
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
  forgetIdentityEdits();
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

function change(client: QueryClient, update: Partial<TeammateView>) {
  act(() => {
    client.setQueryData<TeammateList>(teammateKeys.all, (list) => ({
      ...list!,
      teammates: list!.teammates.map((spark) =>
        spark.id === pip.id ? { ...spark, ...update } : spark,
      ),
    }));
  });
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);

function saves(server: ReturnType<typeof serve>): unknown[] {
  const sent: unknown[] = [];
  server.routes.set(`PATCH /api/teammates/${pip.id}`, (init: RequestInit | undefined) => {
    sent.push(JSON.parse(String(init?.body)));
    return pip;
  });
  return sent;
}

async function leaveAndReturnToSetup() {
  fireEvent.click(tab('Activity'));
  fireEvent.click(tab('Setup'));
  await screen.findByRole('textbox', { name: 'Name' });
}

it('a live rename reaches an untouched form, and saving another field leaves the name alone', async () => {
  const server = serve([pip, wren]);
  const sent = saves(server);
  const client = show();

  await openSpark('Pip');
  change(client, { name: 'New Pip', section: 'Ops' });
  await screen.findByRole('heading', { level: 1, name: 'New Pip' });
  expect(field('Name').value).toBe('New Pip');
  expect(field('Section').value).toBe('Ops');

  await leaveAndReturnToSetup();
  expect(field('Name').value).toBe('New Pip');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);

  fireEvent.change(field('Section'), { target: { value: 'Reviewers' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(sent).toEqual([{ section: 'Reviewers' }]));
});

it('a live rename keeps a role the user typed, and only the role is saved', async () => {
  const server = serve([pip, wren]);
  const sent = saves(server);
  const client = show();

  await openSpark('Pip');
  fireEvent.change(field('Role'), { target: { value: 'Release reviewer' } });
  change(client, { name: 'New Pip', role: 'Docs writer' });
  await screen.findByRole('heading', { level: 1, name: 'New Pip' });
  expect(field('Name').value).toBe('New Pip');
  expect(field('Role').value).toBe('Release reviewer');

  await leaveAndReturnToSetup();
  expect(field('Name').value).toBe('New Pip');
  expect(field('Role').value).toBe('Release reviewer');

  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(sent).toEqual([{ role: 'Release reviewer' }]));
});

it('a live section change keeps a section the user typed', async () => {
  serve([pip, wren]);
  const client = show();

  await openSpark('Pip');
  fireEvent.change(field('Section'), { target: { value: 'Mine' } });
  change(client, { section: 'Ops', name: 'New Pip' });
  await screen.findByRole('heading', { level: 1, name: 'New Pip' });

  await leaveAndReturnToSetup();
  expect(field('Section').value).toBe('Mine');
  expect(field('Name').value).toBe('New Pip');
});

it('saved edits are cleared, so a later live change shows', async () => {
  const server = serve([pip, wren]);
  saves(server);
  const client = show();

  await openSpark('Pip');
  fireEvent.change(field('Role'), { target: { value: 'Release reviewer' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(server.count(/^PATCH /)).toBe(1));
  change(client, { role: 'Release reviewer' });
  change(client, { role: 'Docs writer' });

  await waitFor(() => expect(field('Role').value).toBe('Docs writer'));
});

it('another Spark opened from outside starts on its own file, not the last Spark’s', async () => {
  serve([pip, wren]);
  show();

  await openSpark('Wren');
  fireEvent.click(tab('Instructions and skills'));
  expect(screen.getByTestId('files').textContent).toBe('Wren null');
  back();

  await openSpark('Pip');
  fireEvent.click(screen.getByRole('button', { name: /New skill/ }));
  expect(screen.getByTestId('files').textContent).toBe('Pip {"kind":"new-skill"}');

  act(() => openSparksPage(wren.id));
  await screen.findByRole('heading', { level: 1, name: 'Wren' });
  expect(screen.getByTestId('files').textContent).toBe('Wren null');
});

it('a Spark opened from Used in starts at the top, not at the last Spark’s scroll', async () => {
  const server = serve([pip, wren]);
  server.routes.set(
    `GET /api/teammates/${pip.id}/usage`,
    usage({ sparks: [{ id: wren.id, name: 'Wren' }] }),
  );
  show();

  await openSpark('Pip');
  body().scrollTop = 120;
  fireEvent.click(await screen.findByRole('button', { name: 'Open the Spark Wren' }));
  await screen.findByRole('heading', { level: 1, name: 'Wren' });

  expect(body().scrollTop).toBe(0);
});

it('See where moves focus to the Activity tab', async () => {
  serve([sparkView('Pip', { state: 'working', running: 1, workingIn: [work(1)] })]);
  show();

  await openSpark('Pip');
  const where = screen.getByRole('button', { name: /^See where/ });
  where.focus();
  fireEvent.click(where);

  expect(document.activeElement).toBe(tab('Activity'));
  expect(tab('Activity').getAttribute('aria-controls')).toBe(
    screen.getByRole('tabpanel', { name: 'Activity' }).id,
  );
});

it('a change of state is announced once, politely; a count tick and another Spark are not', async () => {
  serve([pip, wren]);
  const client = show();
  const said = () => document.querySelector('main.sparks .spk-said')!;

  await openSpark('Pip');
  expect(said().getAttribute('role')).toBe('status');
  expect(said().textContent).toBe('');

  change(client, { state: 'working', running: 1, workingIn: [work(1)] });
  await waitFor(() => expect(said().textContent).toBe('Pip: Working'));
  const region = said();

  change(client, { state: 'working', running: 2, workingIn: [work(1), work(2)] });
  await screen.findByText('Working · 2 running');
  expect(said().textContent).toBe('Pip: Working');

  change(client, { state: 'needs_you', needsYou: 1, running: 2 });
  await waitFor(() => expect(said().textContent).toBe('Pip: Needs you'));
  expect(said()).toBe(region);

  back();
  await openSpark('Wren');
  expect(said().textContent).toBe('');
});

it('text typed while a save is on its way is kept, and what was saved stops being an edit', async () => {
  const server = serve([pip, wren]);
  let land = () => {};
  const landed = new Promise<typeof pip>((resolve) => {
    land = () => resolve(pip);
  });
  server.routes.set(`PATCH /api/teammates/${pip.id}`, () => landed);
  const client = show();

  await openSpark('Pip');
  fireEvent.change(field('Role'), { target: { value: 'Release reviewer' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(server.count(/^PATCH /)).toBe(1));
  fireEvent.change(field('Name'), { target: { value: 'Pippin' } });

  await act(async () => {
    land();
    await landed;
  });
  change(client, { role: 'Release reviewer' });
  change(client, { role: 'Docs writer' });

  await waitFor(() => expect(field('Role').value).toBe('Docs writer'));
  expect(field('Name').value).toBe('Pippin');
});

it('the remembered scroll is restored once Activity has loaded enough to hold it', async () => {
  const offsets = new WeakMap<Element, number>();
  let room = Infinity;
  const scrollTop = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!;
  Object.defineProperty(Element.prototype, 'scrollTop', {
    configurable: true,
    get(this: Element) {
      return offsets.get(this) ?? 0;
    },
    set(this: Element, value: number) {
      offsets.set(this, Math.min(value, room));
    },
  });
  try {
    const server = serve([pip, wren]);
    const client = show();

    await openSpark('Pip');
    fireEvent.click(tab('Activity'));
    await screen.findByRole('region', { name: 'Recent activity' });
    body().scrollTop = 300;
    back();
    await card('Pip');

    client.removeQueries({ queryKey: teammateKeys.usage(pip.id) });
    let load = () => {};
    const loaded = new Promise((resolve) => {
      load = () => resolve(usage());
    });
    server.routes.set(`GET /api/teammates/${pip.id}/usage`, () => loaded);
    room = 40;
    await openSpark('Pip');
    expect(tab('Activity').getAttribute('aria-selected')).toBe('true');
    expect(body().scrollTop).toBe(40);

    room = 1_000;
    await act(async () => {
      load();
      await loaded;
    });
    await screen.findByRole('region', { name: 'Recent activity' });
    await waitFor(() => expect(body().scrollTop).toBe(300));

    back();
    await card('Pip');
    client.removeQueries({ queryKey: teammateKeys.usage(pip.id) });
    let reload = () => {};
    const reloaded = new Promise((resolve) => {
      reload = () => resolve(usage());
    });
    server.routes.set(`GET /api/teammates/${pip.id}/usage`, () => reloaded);
    room = 40;
    await openSpark('Pip');
    fireEvent.wheel(body());
    body().scrollTop = 10;
    room = 1_000;
    await act(async () => {
      reload();
      await reloaded;
    });
    await screen.findByRole('region', { name: 'Recent activity' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(body().scrollTop).toBe(10);
  } finally {
    Object.defineProperty(Element.prototype, 'scrollTop', scrollTop);
  }
});

const MEMORY = {
  sparkId: pip.id,
  lines: [
    {
      id: sparkView('L').id,
      text: 'We ship on Thursdays',
      source: 'user',
      conversationId: null,
      conversationTitle: null,
      revision: 1,
      held: false,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
  usedChars: 20,
  maxChars: 1500,
  maxLines: 20,
  lineMaxLength: 200,
};

function serveMemory(remote: boolean) {
  const server = serve([pip, wren]);
  const session = vi.spyOn(phoneApi, 'session').mockResolvedValue({ remote } as RemoteSession);
  onTestFinished(() => session.mockRestore());
  server.routes.set(`GET /api/teammates/${pip.id}/memory`, MEMORY);
  return server;
}

it('a Spark has a Memory tab with its line count, and a View from a chat opens it', async () => {
  const server = serveMemory(false);
  show();
  await openSpark('Pip');
  const memory = await screen.findByRole('tab', { name: 'Memory 1' });
  expect(server.count(`/api/teammates/${pip.id}/memory`)).toBe(1);
  expect(server.count(/\/memory$/)).toBe(1);
  fireEvent.click(memory);
  expect(await screen.findByRole('region', { name: 'What Pip remembers' })).toBeTruthy();
  back();
  act(() => openSparkMemory(wren.id));
  await screen.findByRole('heading', { level: 1, name: 'Wren' });
  expect((await screen.findByRole('tab', { name: /^Memory/ })).getAttribute('aria-selected')).toBe(
    'true',
  );
});

it('a paired device sees no Memory tab and asks for no memory', async () => {
  const server = serveMemory(true);
  show();
  await openSpark('Pip');
  await screen.findByRole('tab', { name: /^Activity/ });
  await waitFor(() => expect(server.count(`/api/teammates/${pip.id}/usage`)).toBe(1));
  expect(screen.queryByRole('tab', { name: /^Memory/ })).toBeNull();
  expect(server.count(/\/memory$/)).toBe(0);
});
