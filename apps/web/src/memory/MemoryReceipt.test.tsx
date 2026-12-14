// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MemoryUndoResult } from '@spark-outpost/contracts';
import { useSettingsRequests } from '../settings/settings-request.ts';
import { useSparksPageRequests, type SparksPageRequest } from '../sparks-page/sparks-route.ts';
import { MemoryReceipt, type ReceiptFacts } from './MemoryReceipt.tsx';
import { OP, juniper, result, serve, withClient, workspace } from './memory-test-support.tsx';

interface Opened {
  settings: string[];
  sparks: SparksPageRequest[];
}

function Listeners({ opened }: { opened: Opened }) {
  useSettingsRequests((section) => opened.settings.push(section));
  useSparksPageRequests((request) => opened.sparks.push(request));
  return null;
}

function show(receipt: ReceiptFacts, remote = false) {
  workspace({ remote });
  const opened: Opened = { settings: [], sparks: [] };
  const { tree, client } = withClient(
    <>
      <Listeners opened={opened} />
      <MemoryReceipt receipt={receipt} conversationId={null} />
    </>,
  );
  render(tree);
  return { opened, client };
}

const undoAnswers = (outcome: MemoryUndoResult['outcome']) =>
  serve(() => ({ body: { operationId: OP, outcome } }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the memory line in a chat', () => {
  it('names the Spark, and Undo removes the line and takes focus', async () => {
    const calls = undoAnswers('undone');
    show(result());
    const undo = await screen.findByRole('button', { name: 'Undo remembering for Juniper' });
    expect(screen.getByRole('status').textContent).toContain('Remembered for Juniper');
    fireEvent.click(undo);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Not remembered'));
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `POST /api/memory/commands/${OP}/undo`,
    ]);
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('status'));
  });

  it('View opens the Spark’s Memory, or Settings → Memory for About me', async () => {
    const spark = show(result());
    fireEvent.click(await screen.findByRole('button', { name: 'View Juniper’s memory' }));
    expect(spark.opened.sparks).toEqual([{ sparkId: juniper.id, tab: 'crew', memory: true }]);
    cleanup();
    const mine = show(result({ target: { kind: 'about_me' } }));
    expect(screen.getByRole('status').textContent).toContain('Remembered about you');
    expect(await screen.findByRole('button', { name: 'Undo remembering about you' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View About me' }));
    expect(mine.opened.settings).toEqual(['memory']);
  });

  it.each([
    ['changed', 'Edited since, not removed', true],
    ['expired', 'Too old to undo', true],
    ['already_undone', 'Not remembered', false],
    ['nothing', 'Nothing to undo', false],
  ] as const)('says what Undo did when it answers %s', async (outcome, words, view) => {
    undoAnswers(outcome);
    show(result());
    fireEvent.click(await screen.findByRole('button', { name: 'Undo remembering for Juniper' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(words + (view ? 'View' : '')),
    );
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  });

  it('shows why Undo failed and keeps the button', async () => {
    serve(() => ({ status: 404, body: { error: 'That save no longer exists.' } }));
    show(result());
    fireEvent.click(await screen.findByRole('button', { name: 'Undo remembering for Juniper' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That save no longer exists.');
    expect(screen.getByRole('button', { name: 'Undo remembering for Juniper' })).toBeTruthy();
  });

  it('offers no Undo once the undo window has passed or the save was undone', async () => {
    show(result({ undoUntil: '2020-01-01T00:00:00.000Z' }));
    await screen.findByRole('button', { name: 'View Juniper’s memory' });
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
    cleanup();
    show(result({ undoUntil: null, undone: true }));
    expect(screen.getByRole('status').textContent).toBe('Not remembered');
  });

  it('says Already remembered and that memory is full, each with a way to the list', async () => {
    show(result({ outcome: 'duplicate', undoUntil: null }));
    expect(screen.getByRole('status').textContent).toContain('Already remembered');
    expect(await screen.findByRole('button', { name: 'View Juniper’s memory' })).toBeTruthy();
    cleanup();
    show(result({ outcome: 'full', lineId: null, undoUntil: null }));
    expect(screen.getByRole('status').textContent).toContain(
      'Juniper’s memory is full, so this wasn’t saved.',
    );
    expect(await screen.findByRole('button', { name: 'Manage Juniper’s memory' })).toBeTruthy();
    cleanup();
    show(result({ outcome: 'full', target: { kind: 'about_me' }, lineId: null, undoUntil: null }));
    expect(screen.getByRole('status').textContent).toContain(
      'About me is full, so this wasn’t saved.',
    );
    expect(await screen.findByRole('button', { name: 'Open Memory' })).toBeTruthy();
  });

  it('keeps the line for a deleted Spark, with nowhere to open', async () => {
    const { client } = show(result({ target: { kind: 'spark', sparkId: null, name: 'Juniper' } }));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.getByRole('status').textContent).toContain('Remembered for Juniper');
    expect(screen.queryByRole('button', { name: /^View/ })).toBeNull();
  });

  it('shows the words without buttons, and asks the server nothing, on a paired device', async () => {
    const calls = serve(() => ({ body: {} }));
    const { client } = show(result(), true);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.getByRole('status').textContent).toBe('Remembered for Juniper');
    expect(screen.queryByRole('button')).toBeNull();
    expect(calls).toEqual([]);
  });
});
