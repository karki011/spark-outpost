// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import type { TeammateList, TeammateView } from '@spark-outpost/contracts';
import { teammateKeys } from '../teammates/teammates-api.ts';
import { forgetIdentityEdits } from './identity-drafts.ts';
import type * as SparkFilesModule from './SparkFiles.tsx';
import { openSparksPage } from './sparks-route.ts';
import {
  back,
  backToSpark,
  body,
  card,
  changeServed,
  editor,
  openEditor,
  openSetup,
  openSpark,
  pip,
  serve,
  show,
  wren,
} from './spark-page-test-kit.tsx';
import { sparkView, usage, work } from './spark-test-support.ts';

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

function crew(count: number): TeammateView[] {
  return Array.from({ length: count }, (_, index) =>
    sparkView(`Spark ${index}`, {
      id: sparkView(`S${index}`).id.replace(/.$/, String(index % 10)),
    }),
  );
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

it('switching between Sparks keeps each one’s scroll, and going back focuses its card', async () => {
  serve([pip, wren]);
  show();

  await openSpark('Pip');
  body().scrollTop = 120;
  back();
  expect(document.activeElement).toBe(await card('Pip'));

  await openSpark('Wren');
  expect(body().scrollTop).toBe(0);
  back();
  expect(document.activeElement).toBe(await card('Wren'));

  await openSpark('Pip');
  expect(body().scrollTop).toBe(120);
});

it('switching between Sparks keeps an unsaved name', async () => {
  serve([pip, wren]);
  show();

  await openSetup('Pip');
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Pippin' } });
  backToSpark('Pip');
  back();
  await openSetup('Wren');
  expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Wren');
  backToSpark('Wren');
  back();

  await openSetup('Pip');
  expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Pippin');
});

function setWorking(client: QueryClient) {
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
}

it('a live update changes the open Spark in place, keeping the typed text, the caret and focus', async () => {
  serve([pip, wren]);
  const client = show();

  await openSetup('Pip');
  const name = screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
  const panel = editor('Setup');
  name.focus();
  fireEvent.change(name, { target: { value: 'Pip the second' } });
  name.setSelectionRange(3, 3);
  expect(screen.getByText('Idle')).toBeTruthy();

  setWorking(client);

  expect(await screen.findByText('Working · 2 running')).toBeTruthy();
  expect(screen.getByRole('textbox', { name: 'Name' })).toBe(name);
  expect(editor('Setup')).toBe(panel);
  expect(name.value).toBe('Pip the second');
  expect(name.selectionStart).toBe(3);
  expect(document.activeElement).toBe(name);
});

it('a live update changes the Spark’s page in place', async () => {
  serve([pip, wren]);
  const client = show();

  await openSpark('Pip');
  const who = screen.getByRole('complementary', { name: 'Pip' });
  expect(screen.getByText('Nothing running.')).toBeTruthy();

  setWorking(client);

  expect(await screen.findByText('I’m working in 2 places.')).toBeTruthy();
  expect(screen.getByText('Working · 2 running')).toBeTruthy();
  expect(screen.getByRole('complementary', { name: 'Pip' })).toBe(who);
});

function change(client: QueryClient, update: Partial<TeammateView>) {
  const apply = (list: TeammateList): TeammateList => ({
    ...list,
    teammates: list.teammates.map((spark) =>
      spark.id === pip.id ? { ...spark, ...update } : spark,
    ),
  });
  changeServed(apply);
  act(() => {
    client.setQueryData<TeammateList>(teammateKeys.all, (list) => apply(list!));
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

async function leaveAndReturnToSetup(name: string) {
  backToSpark(name);
  await openEditor(name, 'Setup');
  await screen.findByRole('textbox', { name: 'Name' });
}

it('a live rename reaches an untouched form, and saving another field leaves the name alone', async () => {
  const server = serve([pip, wren]);
  const sent = saves(server);
  const client = show();

  await openSetup('Pip');
  change(client, { name: 'New Pip', section: 'Ops' });
  await screen.findByRole('heading', { level: 1, name: 'New Pip' });
  expect(field('Name').value).toBe('New Pip');
  expect(field('Section').value).toBe('Ops');

  await leaveAndReturnToSetup('New Pip');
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

  await openSetup('Pip');
  fireEvent.change(field('Role'), { target: { value: 'Release reviewer' } });
  change(client, { name: 'New Pip', role: 'Docs writer' });
  await screen.findByRole('heading', { level: 1, name: 'New Pip' });
  expect(field('Name').value).toBe('New Pip');
  expect(field('Role').value).toBe('Release reviewer');

  await leaveAndReturnToSetup('New Pip');
  expect(field('Name').value).toBe('New Pip');
  expect(field('Role').value).toBe('Release reviewer');

  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(sent).toEqual([{ role: 'Release reviewer' }]));
});

it('a live section change keeps a section the user typed', async () => {
  serve([pip, wren]);
  const client = show();

  await openSetup('Pip');
  fireEvent.change(field('Section'), { target: { value: 'Mine' } });
  change(client, { section: 'Ops', name: 'New Pip' });
  await screen.findByRole('heading', { level: 1, name: 'New Pip' });

  await leaveAndReturnToSetup('New Pip');
  expect(field('Section').value).toBe('Mine');
  expect(field('Name').value).toBe('New Pip');
});

it('saved edits are cleared, so a later live change shows', async () => {
  const server = serve([pip, wren]);
  saves(server);
  const client = show();

  await openSetup('Pip');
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
  await openEditor('Wren', 'Instructions and skills');
  expect(screen.getByTestId('files').textContent).toBe('Wren null');

  act(() => openSparksPage(pip.id));
  await screen.findByRole('heading', { level: 1, name: 'Pip' });
  await openEditor('Pip', 'Setup');
  fireEvent.click(screen.getByRole('button', { name: /New skill/ }));
  expect(screen.getByTestId('files').textContent).toBe('Pip {"kind":"new-skill"}');
  expect(editor('Instructions and skills')).toBeTruthy();

  act(() => openSparksPage(wren.id));
  await screen.findByRole('heading', { level: 1, name: 'Wren' });
  expect(screen.getByTestId('files').textContent).toBe('Wren null');
});

it('a Spark opened from Used in lands on its Setup, at the top', async () => {
  const server = serve([pip, wren]);
  server.routes.set(
    `GET /api/teammates/${pip.id}/usage`,
    usage({ sparks: [{ id: wren.id, name: 'Wren' }] }),
  );
  show();

  await openSetup('Pip');
  body().scrollTop = 120;
  fireEvent.click(await screen.findByRole('button', { name: 'Open the Spark Wren' }));
  await screen.findByRole('heading', { level: 1, name: 'Wren' });

  expect(editor('Setup')).toBeTruthy();
  expect(body().scrollTop).toBe(0);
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

  await openSetup('Pip');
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

function limitScroll() {
  const offsets = new WeakMap<Element, number>();
  const scrollTop = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!;
  const limit = { room: Infinity, undo: () => {} };
  Object.defineProperty(Element.prototype, 'scrollTop', {
    configurable: true,
    get(this: Element) {
      return offsets.get(this) ?? 0;
    },
    set(this: Element, value: number) {
      offsets.set(this, Math.min(value, limit.room));
    },
  });
  limit.undo = () => Object.defineProperty(Element.prototype, 'scrollTop', scrollTop);
  return limit;
}

const PIP_USAGE = `GET /api/teammates/${pip.id}/usage`;

async function leaveScrolled(offset: number) {
  await openSpark('Pip');
  await screen.findByRole('region', { name: 'Recent activity' });
  body().scrollTop = offset;
  back();
  await card('Pip');
}

function holdUsage(server: ReturnType<typeof serve>, client: ReturnType<typeof show>) {
  client.removeQueries({ queryKey: teammateKeys.usage(pip.id) });
  let load = () => {};
  const loaded = new Promise((resolve) => {
    load = () => resolve(usage());
  });
  server.routes.set(PIP_USAGE, () => loaded);
  const now = async () => {
    load();
    await loaded;
  };
  const shown = async () => {
    await act(now);
    await screen.findByRole('region', { name: 'Recent activity' });
  };
  return Object.assign(shown, { now });
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it('the remembered scroll is restored once the activity has loaded enough to hold it', async () => {
  const limit = limitScroll();
  try {
    const server = serve([pip, wren]);
    const client = show();
    await leaveScrolled(300);

    const load = holdUsage(server, client);
    limit.room = 40;
    await openSpark('Pip');
    expect(body().scrollTop).toBe(40);

    limit.room = 1_000;
    await load();
    await waitFor(() => expect(body().scrollTop).toBe(300));

    back();
    await card('Pip');
    const reload = holdUsage(server, client);
    limit.room = 40;
    await openSpark('Pip');
    fireEvent.wheel(body());
    body().scrollTop = 10;
    limit.room = 1_000;
    await reload();
    await pause(30);
    expect(body().scrollTop).toBe(10);
  } finally {
    limit.undo();
  }
});

it('an editor opened while the page still loads is not scrolled to the page’s remembered place', async () => {
  const limit = limitScroll();
  try {
    const server = serve([pip, wren]);
    const client = show();
    await leaveScrolled(300);

    const load = holdUsage(server, client);
    limit.room = 0;
    await openSpark('Pip');
    await openEditor('Pip', 'Setup');
    limit.room = 1_000;
    await act(async () => {
      await load.now();
    });
    await pause(30);

    expect(body().scrollTop).toBe(0);
  } finally {
    limit.undo();
  }
});

it('a page that loaded shorter than the remembered scroll is left alone afterwards', async () => {
  const limit = limitScroll();
  try {
    const server = serve([pip, wren]);
    const client = show();
    await leaveScrolled(300);

    const load = holdUsage(server, client);
    limit.room = 40;
    await openSpark('Pip');
    await load();
    expect(body().scrollTop).toBe(40);
    await pause(400);

    limit.room = 1_000;
    body().append(document.createElement('p'));
    await pause(30);
    expect(body().scrollTop).toBe(40);
  } finally {
    limit.undo();
  }
});

it('the remembered scroll is not put back after something else moved the panel', async () => {
  const limit = limitScroll();
  try {
    const server = serve([pip, wren]);
    const client = show();
    await leaveScrolled(300);

    const load = holdUsage(server, client);
    limit.room = 40;
    await openSpark('Pip');
    body().scrollTop = 10;
    limit.room = 1_000;
    await load();
    await pause(30);
    expect(body().scrollTop).toBe(10);
  } finally {
    limit.undo();
  }
});
