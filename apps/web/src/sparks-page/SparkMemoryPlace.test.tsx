// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import type { RemoteSession } from '@spark-outpost/contracts';
import { line, memoryView } from '../memory/memory-test-support.tsx';
import { createPhoneApi } from '../phone/phone-api.ts';
import { forgetIdentityEdits } from './identity-drafts.ts';
import { more, openEditor, openSpark, pip, serve, show, wren } from './spark-page-test-kit.tsx';
import { openSparkMemory } from './sparks-route.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const phoneApi = apiFor(LOCAL_CONNECTION, createPhoneApi);

afterEach(() => {
  cleanup();
  forgetIdentityEdits();
  vi.unstubAllGlobals();
});

function serveMemory(remote: boolean) {
  const server = serve([pip, wren]);
  const session = vi.spyOn(phoneApi, 'session').mockResolvedValue({ remote } as RemoteSession);
  onTestFinished(() => session.mockRestore());
  server.routes.set(
    `GET /api/teammates/${pip.id}/memory`,
    memoryView([line(1, { text: 'We ship on Thursdays' })], pip.id),
  );
  return server;
}

it('Memory is an editor in a Spark’s menu, with its line count, and a chat’s View opens it', async () => {
  serveMemory(false);
  show();
  await openSpark('Pip');
  fireEvent.click(more('Pip'));
  const item = await screen.findByRole('menuitem', { name: /^Memory/ });
  await waitFor(() => expect(item.textContent).toContain('1 line'));
  fireEvent.click(item);
  const editor = await screen.findByRole('region', { name: 'Memory' });
  await waitFor(() => expect(editor.textContent).toContain('We ship on Thursdays'));
  expect(screen.getByRole('heading', { name: 'What Pip remembers' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Back to Pip' }));
  await screen.findByRole('button', { name: 'More for Pip' });
  act(() => openSparkMemory(wren.id));
  await screen.findByRole('heading', { level: 1, name: 'Wren' });
  expect(await screen.findByRole('region', { name: 'Memory' })).toBeTruthy();
});

it('a paired device gets no Memory editor and asks for no lines', async () => {
  const server = serveMemory(true);
  show();
  await openSpark('Pip');
  await openEditor('Pip', 'Setup');
  fireEvent.click(more('Pip'));
  await screen.findByRole('menuitem', { name: /^Files/ });
  expect(screen.queryByRole('menuitem', { name: /^Memory/ })).toBeNull();
  act(() => openSparkMemory(pip.id));
  expect(screen.queryByRole('region', { name: 'Memory' })).toBeNull();
  expect(server.calls.some((call) => call.includes('/memory'))).toBe(false);
});
