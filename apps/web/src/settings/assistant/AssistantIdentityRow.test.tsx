// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantIdentity, AssistantSettingsView } from '@spark-outpost/contracts';
import { assistantApi, assistantKeys } from '../../api/assistant.ts';
import { AssistantIdentityRow } from './AssistantIdentityRow.tsx';

vi.mock('../../phone/use-remote-client.ts', () => ({
  useRemoteClient: () => ({ remote: false }),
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
  identity: AssistantIdentity;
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
              stored = identity;
              resolve(viewOf(identity));
            }),
          fail: () => act(async () => reject(new Error('Could not save.'))),
        });
      }),
  );
  return { sent, stored: () => stored };
}

function Row({ saved }: { saved: () => AssistantIdentity }) {
  const view = useQuery({
    queryKey: assistantKeys.settings,
    queryFn: () => viewOf(saved()),
    initialData: viewOf(START),
    staleTime: Infinity,
  });
  return <AssistantIdentityRow identity={view.data.identity} />;
}

function show(saved: () => AssistantIdentity) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Row saved={saved} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Change face' }));
}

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
});
