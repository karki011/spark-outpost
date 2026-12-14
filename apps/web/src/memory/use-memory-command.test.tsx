// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MemoryCommand } from '@spark-outpost/contracts';
import { MemoryCommandNote } from './MemoryCommandNote.tsx';
import { atlas, juniper, result, serve, withClient, workspace } from './memory-test-support.tsx';
import { useMemoryCommand } from './use-memory-command.ts';

interface BoxProps {
  sent: (text: string) => void;
  extras?: boolean;
  off?: boolean;
}

function Box({ sent, extras = false, off = false }: BoxProps) {
  const [draft, setDraft] = useState('');
  const memory = useMemoryCommand({
    conversationId: null,
    draft,
    off,
    onSaved: (submitted) => setDraft((current) => (current === submitted ? '' : current)),
  });
  const submit = (plain = false) => {
    if (!plain && memory.take(draft, extras)) return;
    sent(draft);
    setDraft('');
  };
  return (
    <>
      <input
        aria-label="Message"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <button type="button" onClick={() => submit()}>
        Send
      </button>
      <span data-testid="hint">{memory.hint}</span>
      <span data-testid="ready">{memory.ready ? 'ready' : ''}</span>
      <MemoryCommandNote memory={memory} onSendAsMessage={() => submit(true)} />
    </>
  );
}

async function show(props: Partial<BoxProps> = {}, remote = false) {
  workspace({ remote });
  const sent = vi.fn();
  const { tree } = withClient(<Box sent={sent} {...props} />);
  render(tree);
  if (!remote && !props.off) {
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('ready'));
  }
  return sent;
}

const input = () => screen.getByLabelText<HTMLInputElement>('Message');
function type(text: string) {
  fireEvent.change(input(), { target: { value: text } });
}
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send' }));
const commands = (calls: { url: string; body: unknown }[]) =>
  calls.filter((call) => call.url === '/api/memory/commands').map((c) => c.body as MemoryCommand);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a typed remember command', () => {
  it('saves for the named Spark, sends no message and clears the draft', async () => {
    const calls = serve(() => ({ body: result() }));
    const sent = await show();
    type('Juniper, remember we ship on Thursdays');
    expect(screen.getByTestId('hint').textContent).toBe(
      'Saves to Juniper’s memory · all camps · no message is sent',
    );
    send();
    expect((await screen.findByRole('status')).textContent).toContain('Remembered for Juniper');
    expect(sent).not.toHaveBeenCalled();
    expect(input().value).toBe('');
    const [command] = commands(calls);
    expect(command).toMatchObject({
      target: { kind: 'spark', sparkId: juniper.id, expectedName: 'Juniper' },
      text: 'we ship on Thursdays',
      origin: { conversationId: null },
    });
    expect(screen.getByRole('button', { name: 'Undo remembering for Juniper' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View Juniper’s memory' })).toBeTruthy();
  });

  it('saves to About me when the assistant is named', async () => {
    const calls = serve(() => ({
      body: result({ target: { kind: 'about_me' } }),
    }));
    await show();
    type('Nova, remember I prefer short answers');
    expect(screen.getByTestId('hint').textContent).toBe('Saves to About me · no message is sent');
    send();
    expect((await screen.findByRole('status')).textContent).toContain('Remembered about you');
    expect(commands(calls)[0]).toMatchObject({ target: { kind: 'about_me' } });
  });

  it('leaves ordinary messages, slash commands and messages with attachments alone', async () => {
    const calls = serve(() => ({ body: result() }));
    const sent = await show();
    type('What changed in the last release?');
    send();
    type('/plan Juniper, remember we ship on Thursdays');
    send();
    expect(sent.mock.calls.map(([text]) => text as string)).toEqual([
      'What changed in the last release?',
      '/plan Juniper, remember we ship on Thursdays',
    ]);
    cleanup();
    const withFile = await show({ extras: true });
    type('Juniper, remember we ship on Thursdays');
    send();
    expect(withFile).toHaveBeenCalledWith('Juniper, remember we ship on Thursdays');
    expect(commands(calls)).toEqual([]);
  });

  it('sends the command as an ordinary message on a paired device', async () => {
    const calls = serve(() => ({ body: result() }));
    const sent = await show({}, true);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe(''));
    type('Juniper, remember we ship on Thursdays');
    expect(screen.getByTestId('hint').textContent).toBe('');
    send();
    expect(sent).toHaveBeenCalledWith('Juniper, remember we ship on Thursdays');
    expect(calls).toEqual([]);
  });

  it('keeps the draft for an unknown name and saves to the Spark the user picks', async () => {
    const calls = serve(() => ({
      body: result({ target: { kind: 'spark', sparkId: atlas.id, name: 'Atlas' } }),
    }));
    const sent = await show();
    type('Junipr, remember we ship on Thursdays');
    send();
    const note = await screen.findByRole('status');
    expect(note.textContent).toContain('No Spark has that name, so nothing was saved.');
    expect(input().value).toBe('Junipr, remember we ship on Thursdays');
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Save to' }));
    expect(screen.getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual([
      'Juniper',
      'Atlas',
      'About me',
    ]);
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Atlas' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Remembered for Atlas'),
    );
    expect(commands(calls)[0]).toMatchObject({
      target: { kind: 'spark', sparkId: atlas.id, expectedName: 'Atlas' },
      text: 'we ship on Thursdays',
    });
    expect(input().value).toBe('');
    expect(sent).not.toHaveBeenCalled();
  });

  it('offers the picker for two names and lets a rejected command go as a message', async () => {
    const calls = serve(() => ({ body: result() }));
    const sent = await show();
    type('Juniper and Atlas, remember tabs');
    send();
    expect((await screen.findByRole('status')).textContent).toContain(
      'A line is saved for one Spark at a time, so nothing was saved.',
    );
    expect(screen.getByRole('button', { name: 'Save to' })).toBeTruthy();
    type('Juniper, remember tabs and then deploy it');
    send();
    expect((await screen.findByRole('status')).textContent).toContain(
      'Nothing was saved: this asks for something else too.',
    );
    expect(screen.queryByRole('button', { name: 'Save to' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send as a message' }));
    expect(sent).toHaveBeenCalledWith('Juniper, remember tabs and then deploy it');
    expect(calls).toEqual([]);
  });

  it('hides a rejection once the draft is corrected', async () => {
    serve(() => ({ body: result() }));
    await show();
    type('Junipr, remember tabs');
    send();
    await screen.findByRole('status');
    type('Juniper, remember tabs');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it.each([
    ['secret', null, 'Remove sensitive information before saving.'],
    ['invalid', 'too_long', 'That is over 200 characters. Shorten it and save again.'],
    ['full', null, 'Juniper’s memory is full, so this wasn’t saved.'],
  ] as const)('says one plain line for %s and keeps the draft', async (outcome, reason, words) => {
    serve(() => ({ body: result({ outcome, reason, lineId: null, undoUntil: null }) }));
    await show();
    type('Juniper, remember we ship on Thursdays');
    send();
    expect((await screen.findByRole('status')).textContent).toContain(words);
    expect(input().value).toBe('Juniper, remember we ship on Thursdays');
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  });

  it('says Already remembered for a duplicate and clears the draft', async () => {
    serve(() => ({ body: result({ outcome: 'duplicate', undoUntil: null }) }));
    await show();
    type('Juniper, remember we ship on Thursdays');
    send();
    expect((await screen.findByRole('status')).textContent).toContain('Already remembered');
    expect(input().value).toBe('');
  });

  it('asks again with the current name after a rename, under a new operation id', async () => {
    const calls = serve((_call, index) => ({
      body:
        index === 0
          ? result({
              outcome: 'target_mismatch',
              reason: 'renamed',
              target: { kind: 'spark', sparkId: juniper.id, name: 'Rowan' },
              lineId: null,
              undoUntil: null,
            })
          : result({ target: { kind: 'spark', sparkId: juniper.id, name: 'Rowan' } }),
    }));
    await show();
    type('Juniper, remember we ship on Thursdays');
    send();
    expect((await screen.findByRole('status')).textContent).toContain(
      'That Spark is now called Rowan. Nothing was saved.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save to Rowan' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Remembered for Rowan'),
    );
    const [first, second] = commands(calls);
    expect(second!.target).toMatchObject({ sparkId: juniper.id, expectedName: 'Rowan' });
    expect(second!.operationId).not.toBe(first!.operationId);
  });

  it('retries a lost connection with the same operation id', async () => {
    const calls = serve((_call, index) => (index === 0 ? 'offline' : { body: result() }));
    await show();
    type('Juniper, remember we ship on Thursdays');
    send();
    expect((await screen.findByRole('status')).textContent).toContain('Remembered for Juniper');
    const [first, second] = commands(calls);
    expect(second!.operationId).toBe(first!.operationId);
  });

  it('keeps the draft when the server stays unreachable and Try again reuses the id', async () => {
    let online = false;
    const calls = serve(() => (online ? { body: result() } : 'offline'));
    await show();
    type('Juniper, remember we ship on Thursdays');
    send();
    const again = await screen.findByRole('button', { name: 'Try again' }, { timeout: 4000 });
    expect(screen.getByRole('status').textContent).toContain('Not saved.');
    expect(input().value).toBe('Juniper, remember we ship on Thursdays');
    online = true;
    fireEvent.click(again);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Remembered for Juniper'),
    );
    const sentIds = new Set(commands(calls).map((command) => command.operationId));
    expect(sentIds.size).toBe(1);
  });
});
