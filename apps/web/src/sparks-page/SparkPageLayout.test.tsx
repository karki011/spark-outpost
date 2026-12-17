// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { announceTeammateCreated } from '../teammates/teammate-store.ts';
import { forgetIdentityEdits } from './identity-drafts.ts';
import type * as SparkFilesModule from './SparkFiles.tsx';
import { openSparksPage } from './sparks-route.ts';
import {
  backToSpark,
  card,
  editor,
  more,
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

it('a Spark’s page opens on who it is and what it did, with the editors behind the menu', async () => {
  serve([sparkView('Pip', { state: 'working', running: 1, workingIn: [work(1)] })]);
  show();

  await openSpark('Pip');

  expect(screen.queryByRole('tab')).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
  expect(screen.getByText('Working')).toBeTruthy();
  expect(screen.getByText('I’m working in Chat 1.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Open the chat Chat 1' })).toBeTruthy();
  expect(await screen.findByRole('region', { name: 'Recent activity' })).toBeTruthy();
  const primary = [...document.querySelectorAll('main.sparks .btn.primary')];
  expect(primary.map((button) => button.textContent)).toEqual(['Talk to Pip']);

  fireEvent.click(more('Pip'));
  const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
  expect(items).toEqual(['Setup', 'Instructions and skills', 'Files', 'Try it', 'Ask an agent']);
});

it('an editor opened from the menu takes focus on its title, and going back returns it to the menu button', async () => {
  serve([pip, wren]);
  show();

  await openSpark('Pip');
  const setup = await openEditor('Pip', 'Setup');
  const title = screen.getByRole('heading', { level: 2, name: 'Setup' });
  expect(document.activeElement).toBe(title);
  expect(setup.getAttribute('aria-labelledby')).toBe(title.id);
  expect(screen.getByRole('textbox', { name: 'Name' })).toBeTruthy();

  await openEditor('Pip', 'Files');
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Files' }));
  expect(screen.getByTestId('files').textContent).toBe('Pip null');

  backToSpark('Pip');
  expect(document.activeElement).toBe(more('Pip'));
  expect(screen.queryByRole('region', { name: 'Files' })).toBeNull();
});

it('the menu closes on Escape and gives focus back to its button', async () => {
  serve([pip]);
  show();

  await openSpark('Pip');
  fireEvent.click(more('Pip'));
  const menu = await screen.findByRole('menu', { name: 'More for Pip' });
  expect(more('Pip').getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Setup' }));

  fireEvent.keyDown(menu, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(
    screen.getByRole('menuitem', { name: /^Instructions and skills/ }),
  );
  fireEvent.keyDown(menu, { key: 'Escape' });

  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(more('Pip'));
  expect(more('Pip').getAttribute('aria-expanded')).toBe('false');
});

it('Try it from the menu opens Setup with the try panel, and closes it again', async () => {
  serve([pip]);
  show();

  await openSpark('Pip');
  fireEvent.click(more('Pip'));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Try it' }));

  const tryPanel = await screen.findByRole('region', { name: 'Try it' });
  expect(editor('Setup')).toBeTruthy();
  expect(document.activeElement).toBe(tryPanel);

  fireEvent.click(more('Pip'));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Close Try it' }));
  expect(screen.queryByRole('region', { name: 'Try it' })).toBeNull();
  expect(document.activeElement).toBe(more('Pip'));

  fireEvent.click(more('Pip'));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Try it' }));
  await screen.findByRole('region', { name: 'Try it' });
  backToSpark('Pip');
  await openEditor('Pip', 'Setup');
  expect(screen.queryByRole('region', { name: 'Try it' })).toBeNull();
});

function serveUsedIn() {
  const server = serve([pip, wren]);
  server.routes.set(
    `GET /api/teammates/${pip.id}/usage`,
    usage({ sparks: [{ id: wren.id, name: 'Wren' }] }),
  );
}

const openWrenFromUsedIn = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Open the Spark Wren' }));
  await screen.findByRole('heading', { level: 1, name: 'Wren' });
};

it('Try it stays with its Spark: another Spark opened from Used in shows ordinary Setup', async () => {
  serveUsedIn();
  show();

  await openSpark('Pip');
  fireEvent.click(more('Pip'));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Try it' }));
  await screen.findByRole('region', { name: 'Try it' });
  await openWrenFromUsedIn();

  expect(editor('Setup')).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Try it' })).toBeNull();
  fireEvent.click(more('Wren'));
  expect(await screen.findByRole('menuitem', { name: 'Try it' })).toBeTruthy();
});

it('Used in opens Setup even for a Spark last left on its own page', async () => {
  serveUsedIn();
  show();

  await openSpark('Wren');
  fireEvent.click(screen.getByRole('button', { name: 'All Sparks' }));
  await openSetup('Pip');
  await openWrenFromUsedIn();

  expect(editor('Setup')).toBeTruthy();
});

it('a save that fails after going back to the Spark still says Not saved', async () => {
  const server = serve([pip]);
  let fail = () => {};
  const failed = new Promise((_, reject) => {
    fail = () => reject(new Error('offline'));
  });
  failed.catch(() => {});
  server.routes.set(`PATCH /api/teammates/${pip.id}`, () => failed);
  show();

  await openSetup('Pip');
  fireEvent.change(screen.getByRole('textbox', { name: 'Role' }), {
    target: { value: 'Release reviewer' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  backToSpark('Pip');
  expect((await screen.findByText('Saving…')).getAttribute('role')).toBe('status');

  await act(async () => {
    fail();
    await failed.catch(() => {});
  });

  expect((await screen.findByText('Not saved')).getAttribute('role')).toBe('status');
});

it('a new Spark opens on Setup', async () => {
  serve([pip, wren]);
  show();
  await card('Pip');

  act(() => announceTeammateCreated(wren));

  await screen.findByRole('heading', { level: 1, name: 'Wren' });
  expect(editor('Setup')).toBeTruthy();
});

it('a Spark left on an editor comes back on that editor', async () => {
  serve([pip, wren]);
  show();

  await openSetup('Pip');
  act(() => openSparksPage(wren.id));
  await screen.findByRole('heading', { level: 1, name: 'Wren' });
  expect(screen.queryByRole('region', { name: 'Setup' })).toBeNull();

  act(() => openSparksPage(pip.id));
  await screen.findByRole('heading', { level: 1, name: 'Pip' });
  expect(editor('Setup')).toBeTruthy();
});
