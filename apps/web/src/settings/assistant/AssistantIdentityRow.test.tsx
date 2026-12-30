// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AssistantIdentity,
  AssistantIdentityPatch,
  AssistantSettingsView,
} from '@spark-outpost/contracts';
import { createAssistantApi, assistantKeys } from '../../api/assistant.ts';
import { keepSettingsReply, withIdentityPatch } from '../../api/assistant-cache.ts';
import { AssistantIdentityRow } from './AssistantIdentityRow.tsx';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { apiFor } from '../../places/place-queries.ts';

const assistantApi = apiFor(LOCAL_CONNECTION, createAssistantApi);

vi.mock('../../phone/use-pane-remote.ts', () => ({
  usePaneRemote: () => ({ remote: false }),
}));
vi.mock('../../ui/DocLink.tsx', async () => {
  const { createContext } = await import('react');
  return { DocLink: () => null, DocsReachable: createContext(false) };
});
vi.mock('../setting-focus.ts', () => ({ useSettingFocus: () => undefined }));

const START: AssistantIdentity = { name: 'Juniper', face: { shape: 'round', color: 'ember' } };

function viewOf(identity: AssistantIdentity): AssistantSettingsView {
  return {
    settings: {} as AssistantSettingsView['settings'],
    runsOn: null,
    conversationId: null,
    identity,
    session: null,
    notice: null,
    busy: false,
  };
}

interface Sent {
  identity: AssistantIdentityPatch;
  finish: () => Promise<void>;
  fail: () => Promise<void>;
}

function serverThatWaits() {
  let stored = START;
  const sent: Sent[] = [];
  vi.spyOn(assistantApi, 'saveIdentity').mockImplementation(
    (identity) =>
      new Promise((resolve, reject) => {
        sent.push({
          identity,
          finish: () =>
            act(async () => {
              stored = withIdentityPatch(stored, identity);
              resolve(viewOf(stored));
            }),
          fail: () => act(async () => reject(new Error('Could not save.'))),
        });
      }),
  );
  return { sent, stored: () => stored };
}

function Row({ saved }: { saved: () => AssistantIdentity | Promise<AssistantIdentity> }) {
  const view = useQuery({
    queryKey: assistantKeys.settings,
    queryFn: async () => viewOf(await saved()),
    initialData: viewOf(START),
    staleTime: Infinity,
  });
  return <AssistantIdentityRow identity={view.data.identity} />;
}

type Saved = () => AssistantIdentity | Promise<AssistantIdentity>;

function open(client: QueryClient, saved: Saved) {
  const shown = render(
    <QueryClientProvider client={client}>
      <Row saved={saved} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Change face' }));
  return shown;
}

function show(saved: Saved) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  open(client, saved);
  return client;
}

const cached = (client: QueryClient) =>
  client.getQueryData<AssistantSettingsView>(assistantKeys.settings)!;
const NEWER_SETTINGS = { acts: 'act' } as AssistantSettingsView['settings'];

function typeOnly(name: string) {
  fireEvent.change(nameBox(), { target: { value: name } });
}

function hintOf(control: HTMLElement): string {
  const id = control.getAttribute('aria-describedby');
  return (id && document.getElementById(id)?.textContent) || '';
}

const changeFace = () => screen.getByRole('button', { name: 'Change face' });

const nameBox = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Assistant name' });
const radio = (name: string) => screen.getByRole('radio', { name });

const sentOff = () => act(async () => {});

function typeName(name: string) {
  fireEvent.change(nameBox(), { target: { value: name } });
  fireEvent.submit(nameBox().closest('form')!);
}

async function finishAll(sent: Sent[]) {
  for (let index = 0; index < sent.length; index += 1) await sent[index]!.finish();
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AssistantIdentityRow', () => {
  it('keeps a new name when a face is picked while the name is still saving', async () => {
    const server = serverThatWaits();
    show(server.stored);
    typeName('Sorrel');
    fireEvent.click(radio('Cloud'));
    await sentOff();
    await finishAll(server.sent);

    expect(server.stored()).toEqual({ name: 'Sorrel', face: { shape: 'cloud', color: 'ember' } });
    expect(radio('Cloud').getAttribute('aria-checked')).toBe('true');
    expect(nameBox().value).toBe('Sorrel');
  });

  it('keeps a shape and a colour picked one after the other while saves are open', async () => {
    const server = serverThatWaits();
    show(server.stored);
    fireEvent.click(radio('Cloud'));
    fireEvent.click(radio('Sky'));
    await sentOff();
    await finishAll(server.sent);

    expect(server.stored()).toEqual({ name: 'Juniper', face: { shape: 'cloud', color: 'sky' } });
  });

  it('sends one save at a time, in the order they were made', async () => {
    const server = serverThatWaits();
    show(server.stored);
    typeName('Sorrel');
    fireEvent.click(radio('Cloud'));
    await sentOff();

    expect(server.sent).toHaveLength(1);
    await server.sent[0]!.finish();
    expect(server.sent).toHaveLength(2);
    await server.sent[1]!.finish();
  });

  it('goes back to what is saved when a save fails and keeps the typed name to try again', async () => {
    const server = serverThatWaits();
    show(server.stored);
    typeName('Sorrel');
    fireEvent.click(radio('Cloud'));
    await sentOff();
    await server.sent[0]!.fail();
    await finishAll(server.sent.slice(1));

    expect(await screen.findByText('Could not save.')).toBeTruthy();
    expect(nameBox().value).toBe('Sorrel');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(false);
    expect(server.stored().name).toBe('Juniper');
  });

  it('keeps a saved name when a refetch that started before the save lands after it', async () => {
    const server = serverThatWaits();
    let landOld!: (identity: AssistantIdentity) => void;
    const slowRead = new Promise<AssistantIdentity>((resolve) => {
      landOld = resolve;
    });
    const client = show(() => slowRead);
    void client.refetchQueries({ queryKey: assistantKeys.settings });
    await sentOff();
    typeName('Sorrel');
    await sentOff();
    await server.sent[0]!.finish();
    await act(async () => landOld(START));
    expect(nameBox().value).toBe('Sorrel');

    fireEvent.click(radio('Cloud'));
    await sentOff();
    await finishAll(server.sent.slice(1));

    expect(server.stored()).toEqual({ name: 'Sorrel', face: { shape: 'cloud', color: 'ember' } });
    expect(nameBox().value).toBe('Sorrel');
  });

  it('shows a failed face save on the face row and leaves the name field valid', async () => {
    const server = serverThatWaits();
    show(server.stored);
    fireEvent.click(radio('Cloud'));
    await sentOff();
    await server.sent[0]!.fail();

    expect(hintOf(changeFace())).toBe('Could not save.');
    expect(nameBox().getAttribute('aria-invalid')).toBeNull();
    expect(hintOf(nameBox())).not.toContain('Could not save.');
  });

  it('shows a failed name save on the name row and leaves the face row alone', async () => {
    const server = serverThatWaits();
    show(server.stored);
    typeName('Sorrel');
    await sentOff();
    await server.sent[0]!.fail();

    expect(hintOf(nameBox())).toBe('Could not save.');
    expect(nameBox().getAttribute('aria-invalid')).toBe('true');
    expect(hintOf(changeFace())).not.toContain('Could not save.');
  });

  it('keeps a name still saving when the section is left, reopened and a face is picked', async () => {
    const server = serverThatWaits();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const first = open(client, server.stored);
    typeName('Sorrel');
    await sentOff();
    first.unmount();
    open(client, server.stored);
    fireEvent.click(radio('Cloud'));
    await sentOff();
    await finishAll(server.sent);

    expect(server.stored()).toEqual({ name: 'Sorrel', face: { shape: 'cloud', color: 'ember' } });
    expect(cached(client).identity).toEqual(server.stored());
  });

  it('keeps a saved name when an older settings reply lands after it', async () => {
    const server = serverThatWaits();
    const client = show(server.stored);
    typeName('Sorrel');
    await sentOff();
    await server.sent[0]!.finish();
    await act(async () =>
      keepSettingsReply(client, { ...viewOf(START), settings: NEWER_SETTINGS }),
    );

    expect(cached(client).identity.name).toBe('Sorrel');
    expect(cached(client).settings).toEqual(NEWER_SETTINGS);
    expect(nameBox().value).toBe('Sorrel');
  });

  it('keeps newer settings when an identity reply that read older ones lands after them', async () => {
    const server = serverThatWaits();
    const client = show(server.stored);
    typeName('Sorrel');
    await sentOff();
    await act(async () =>
      keepSettingsReply(client, { ...viewOf(START), settings: NEWER_SETTINGS }),
    );
    await server.sent[0]!.finish();

    expect(cached(client).settings).toEqual(NEWER_SETTINGS);
    expect(cached(client).identity.name).toBe('Sorrel');
  });

  it('drops the error of a name save that a later name save replaced', async () => {
    const server = serverThatWaits();
    show(server.stored);
    typeName('Sorrel');
    typeName('Maple');
    await sentOff();
    await server.sent[0]!.fail();
    await finishAll(server.sent.slice(1));

    expect(server.stored().name).toBe('Maple');
    expect(nameBox().getAttribute('aria-invalid')).toBeNull();
    expect(hintOf(nameBox())).not.toContain('Could not save.');
  });

  it('drops the error of a face save that a later face save replaced', async () => {
    const server = serverThatWaits();
    show(server.stored);
    fireEvent.click(radio('Cloud'));
    fireEvent.click(radio('Sky'));
    await sentOff();
    await server.sent[0]!.fail();
    await finishAll(server.sent.slice(1));

    expect(server.stored().face?.color).toBe('sky');
    expect(hintOf(changeFace())).not.toContain('Could not save.');
  });

  it('drops a name error when the name is typed back to the saved one, and keeps a face error', async () => {
    const server = serverThatWaits();
    show(server.stored);
    typeName('Sorrel');
    fireEvent.click(radio('Cloud'));
    await sentOff();
    await server.sent[0]!.fail();
    await server.sent[1]!.fail();
    expect(nameBox().getAttribute('aria-invalid')).toBe('true');
    typeOnly('Juniper');

    expect(nameBox().getAttribute('aria-invalid')).toBeNull();
    expect(hintOf(nameBox())).not.toContain('Could not save.');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
    expect(hintOf(changeFace())).toBe('Could not save.');
  });
});
