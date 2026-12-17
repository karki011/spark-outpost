// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { teammateKeys } from '../teammates/teammates-api.ts';
import { forgetIdentityEdits } from './identity-drafts.ts';
import type * as SparkFilesModule from './SparkFiles.tsx';
import {
  back,
  body,
  card,
  openEditor,
  openSpark,
  pip,
  serve,
  show,
  wren,
} from './spark-page-test-kit.tsx';
import { usage } from './spark-test-support.ts';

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
vi.mock('./ongoing-builder.ts', () => ({
  forgetClosedBuilder: () => {},
  useOngoingBuilder: () => () => {},
}));
vi.mock('./WorkflowsTab.tsx', () => ({
  useWorkflowCount: () => null,
  WorkflowsTab: () => null,
  RunsTab: () => null,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  forgetIdentityEdits();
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

it('an unrelated refresh of data already shown does not keep the restore waiting', async () => {
  const limit = limitScroll();
  try {
    serve([pip, wren]);
    const client = show();
    await leaveScrolled(300);

    limit.room = 40;
    client.setQueryData(['elsewhere'], 1);
    void client.fetchQuery({ queryKey: ['elsewhere'], queryFn: () => new Promise(() => {}) });
    await openSpark('Pip');
    await screen.findByRole('region', { name: 'Recent activity' });
    await pause(400);
    limit.room = 1_000;
    body().append(document.createElement('p'));
    await pause(30);

    expect(body().scrollTop).toBe(40);
  } finally {
    limit.undo();
  }
});
