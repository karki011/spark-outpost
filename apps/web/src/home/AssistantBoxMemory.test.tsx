// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemoryCommand } from '@spark-outpost/contracts';
import { createAssistantApi } from '../api/assistant.ts';
import { juniper, result, serve, withClient, workspace } from '../memory/memory-test-support.tsx';
import { AssistantBox } from './AssistantBox.tsx';
import { resetHomeSession } from './home-session.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const assistantApi = apiFor(LOCAL_CONNECTION, createAssistantApi);

const asked = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../ask/use-ask.ts', () => ({
  useAsk: () => ({ send: asked.send, pages: [], asks: [], error: null }),
  useAssistantChat: () => ({ id: null, detail: undefined }),
}));

function box(remote = false) {
  workspace({ remote });
  const handoff = vi.spyOn(assistantApi, 'handoff');
  render(
    withClient(
      <AssistantBox
        identity={{ name: 'Nova', face: null }}
        acts="act"
        sparks={[juniper]}
        camps={[]}
        targets={null}
        onOpenId={() => undefined}
      />,
    ).tree,
  );
  const field = screen.getByLabelText<HTMLTextAreaElement>('Ask Nova');
  return { field, handoff };
}

function say(field: HTMLTextAreaElement, text: string) {
  fireEvent.change(field, { target: { value: text } });
  fireEvent.keyDown(field, { key: 'Enter' });
}

async function sayWhenSaving(field: HTMLTextAreaElement, text: string, hint: string) {
  fireEvent.change(field, { target: { value: text } });
  await screen.findByText(hint);
  fireEvent.keyDown(field, { key: 'Enter' });
}

const commands = (calls: { url: string; body: unknown }[]) =>
  calls.filter((call) => call.url === '/api/memory/commands').map((c) => c.body as MemoryCommand);

beforeEach(() => {
  resetHomeSession();
  asked.send.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a remember command typed on Home', () => {
  it('saves for the Spark with no chat, asks nobody and hands nothing off', async () => {
    const calls = serve(() => ({ body: result() }));
    const { field, handoff } = box();
    await sayWhenSaving(
      field,
      '@Juniper remember we ship on Thursdays',
      'Saves to Juniper’s memory · all camps · no message is sent',
    );
    await waitFor(() => expect(commands(calls)).toHaveLength(1));
    expect(
      (await screen.findByText('Remembered for Juniper')).closest('[role="status"]'),
    ).toBeTruthy();
    expect(commands(calls)[0]).toMatchObject({
      target: { kind: 'spark', sparkId: juniper.id, expectedName: 'Juniper' },
      text: 'we ship on Thursdays',
      origin: { conversationId: null },
    });
    expect(field.value).toBe('');
    expect(asked.send).not.toHaveBeenCalled();
    expect(handoff).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('saves to About me when the assistant is named', async () => {
    const calls = serve(() => ({ body: result({ target: { kind: 'about_me' } }) }));
    const { field } = box();
    await sayWhenSaving(
      field,
      'Nova, remember I prefer short answers',
      'Saves to About me · no message is sent',
    );
    await waitFor(() => expect(commands(calls)).toHaveLength(1));
    expect(await screen.findByText('Remembered about you')).toBeTruthy();
    expect(commands(calls)[0]!.target).toEqual({ kind: 'about_me' });
    expect(asked.send).not.toHaveBeenCalled();
  });

  it('keeps the draft for an unknown name and asks nobody', async () => {
    const calls = serve(() => ({ body: result({ target: { kind: 'about_me' } }) }));
    const { field } = box();
    await sayWhenSaving(field, 'Nova, remember tabs', 'Saves to About me · no message is sent');
    await screen.findByText('Remembered about you');
    say(field, 'Junipr, remember tabs');
    expect(await screen.findByText('No Spark has that name, so nothing was saved.')).toBeTruthy();
    expect(field.value).toBe('Junipr, remember tabs');
    expect(commands(calls)).toHaveLength(1);
    expect(asked.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Send as a message' }));
    expect(asked.send).toHaveBeenCalledWith('Junipr, remember tabs', false);
  });

  it('asks the assistant as usual on a paired device', async () => {
    const calls = serve(() => ({ body: result() }));
    const { field } = box(true);
    say(field, 'Nova, remember I prefer short answers');
    expect(asked.send).toHaveBeenCalledWith('Nova, remember I prefer short answers', false);
    expect(commands(calls)).toEqual([]);
  });
});
