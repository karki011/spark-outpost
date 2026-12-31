// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AssistantActs,
  AssistantIdentity,
  ConversationDetail,
  HomeHandoffResult,
} from '@spark-outpost/contracts';
import type * as AssistantModule from '../api/assistant.ts';
import { createAssistantApi } from '../api/assistant.ts';
import type * as ClientModule from '../api/client.ts';
import type * as DictationModule from '../voice/use-dictation-draft.ts';
import { createApi, ApiError, queryKeys } from '../api/client.ts';
import type * as IslandModule from '../island/island-api.ts';
import { createQueueApi } from '../chat/queue/queue-api.ts';
import { openWorkflowRun } from '../crew-flows/run-route.ts';
import { sparkView, uuid } from '../sparks-page/spark-test-support.ts';
import { AssistantBox } from './AssistantBox.tsx';
import { homeSession, resetHomeSession } from './home-session.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';

const assistantApi = apiFor(LOCAL_CONNECTION, createAssistantApi);
const api = apiFor(LOCAL_CONNECTION, createApi);
const queueApi = apiFor(LOCAL_CONNECTION, createQueueApi);

vi.mock('../api/assistant.ts', async (original) => {
  const actual = await original<typeof AssistantModule>();
  const { LOCAL_CONNECTION } = await import('../places/place-connection.ts');
  const assistantApi = {
    ...actual.createAssistantApi(LOCAL_CONNECTION),
    history: vi.fn(async () => ({ exchanges: [], topics: [], older: null })),
    settings: vi.fn(async () => ({ conversationId: null })),
    handoff: vi.fn(),
  };
  return { ...actual, assistantApi, createAssistantApi: () => assistantApi };
});
vi.mock('../island/island-api.ts', async (original) => {
  const actual = await original<typeof IslandModule>();
  const { LOCAL_CONNECTION } = await import('../places/place-connection.ts');
  const islandApi = {
    ...actual.createIslandApi(LOCAL_CONNECTION),
    assistant: vi.fn(async () => ASSISTANT),
  };
  return { ...actual, islandApi, createIslandApi: () => islandApi };
});
vi.mock('../api/client.ts', async (original) => {
  const actual = await original<typeof ClientModule>();
  const { LOCAL_CONNECTION } = await import('../places/place-connection.ts');
  const api = { ...actual.createApi(LOCAL_CONNECTION), getConversation: vi.fn() };
  return { ...actual, api, createApi: () => api, useApi: () => api };
});
const heard = vi.hoisted(() => ({ spoken: () => undefined as void }));
vi.mock('../voice/use-dictation-draft.ts', async (original) => {
  const actual = await original<typeof DictationModule>();
  return {
    useDictationDraft: (...args: Parameters<typeof actual.useDictationDraft>) => {
      heard.spoken = args[3] ?? (() => undefined);
      return actual.useDictationDraft(...args);
    },
  };
});
vi.mock('../projects/use-add-folder.tsx', () => ({
  useAddFolder: ({ onAdded }: { onAdded: (project: { id: string }) => void }) => ({
    actions: [
      {
        id: 'add-folder',
        label: 'Add folder…',
        onSelect: () => onAdded({ id: '00000000-0000-4000-8000-000000000043' }),
      },
      { id: 'clone-repo', label: 'Clone a repository…', onSelect: () => undefined },
    ],
    flow: null,
  }),
}));
vi.mock('../crew-flows/run-route.ts', () => ({ openWorkflowRun: vi.fn() }));
vi.mock('../chat/queue/queue-api.ts', () => {
  const queueApi = { add: vi.fn(async () => null) };
  return { queueApi, createQueueApi: () => queueApi };
});
vi.mock('../api/chat-detail.ts', () => ({ invalidateChatDetail: vi.fn(async () => undefined) }));

const ASSISTANT = '00000000-0000-4000-8000-00000000a551';
const NOVA: AssistantIdentity = { name: 'Nova', face: null };
const JUNIPER = sparkView('Juniper');
const CAMPS = [{ id: uuid(42), name: 'spark-outpost' }];
const HANDED: HomeHandoffResult = {
  sparkName: 'Juniper',
  conversationId: uuid(77),
  workflowRunId: uuid(78),
};
const handoff = vi.mocked(assistantApi.handoff);
const settings = vi.mocked(assistantApi.settings);
const history = vi.mocked(assistantApi.history);
const conversation = vi.mocked(api.getConversation);
const queued = vi.mocked(queueApi.add);
const openRun = vi.mocked(openWorkflowRun);

beforeEach(() => {
  resetHomeSession();
  handoff.mockReset();
  handoff.mockResolvedValue(HANDED);
  settings.mockResolvedValue({ conversationId: null } as never);
  history.mockClear();
  queued.mockClear();
});
afterEach(cleanup);

function box(acts: AssistantActs, identity: AssistantIdentity = NOVA) {
  const onOpenId = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AssistantBox
        identity={identity}
        acts={acts}
        sparks={[JUNIPER]}
        camps={CAMPS}
        targets={null}
        onOpenId={onOpenId}
      />
    </QueryClientProvider>,
  );
  return { client, onOpenId, input: screen.getByRole('textbox') as HTMLTextAreaElement };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function chatDetail(status: string, messages: number): ConversationDetail {
  return {
    conversation: { latestRun: { id: uuid(90), status } },
    messages: Array.from({ length: messages }, () => ({})),
    approvals: [],
  } as unknown as ConversationDetail;
}

function send(input: HTMLTextAreaElement, text: string) {
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

describe('Home’s message box', () => {
  it('asks the assistant through the queue the island’s Ask tab uses', async () => {
    const { input } = box('manual');

    send(input, 'What needs me?');

    await waitFor(() => expect(queued).toHaveBeenCalledTimes(1));
    expect(queued.mock.calls[0]).toEqual([
      ASSISTANT,
      expect.any(String),
      'What needs me?',
      undefined,
    ]);
    expect(input.value).toBe('');
    expect(handoff).not.toHaveBeenCalled();
  });

  it('is labelled Ask Spark while the assistant has no name', () => {
    box('manual', { name: null, face: null });

    expect(screen.getByLabelText('Ask Spark')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Message Ask Spark' })).toBeTruthy();
  });

  it('in Manual shows Confirm handoff with where it runs and returns, and starts nothing until confirmed', async () => {
    const { input } = box('manual');

    send(input, '@juniper Review the retry change in #612');

    const dialog = screen.getByRole('dialog', { name: 'Confirm handoff' });
    const facts = [...dialog.querySelectorAll('dt')].map(
      (term) => `${term.textContent}: ${term.nextElementSibling?.textContent}`,
    );
    expect(facts).toEqual(
      expect.arrayContaining([
        'Spark: Juniper',
        'Request: Review the retry change in #612',
        'Runs in: A new chat with no camp',
      ]),
    );
    expect(dialog.textContent).toContain('Nova hands one job to Juniper');
    expect(handoff).not.toHaveBeenCalled();
    expect(input.value).toBe('@juniper Review the retry change in #612');

    fireEvent.click(within(dialog).getByRole('button', { name: /Camp/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'spark-outpost' }));
    expect(dialog.textContent).toContain('A new chat in spark-outpost');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hand off' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(handoff).toHaveBeenCalledWith({
      sparkId: JUNIPER.id,
      spark: 'Juniper',
      request: 'Review the retry change in #612',
      projectId: CAMPS[0]!.id,
      messageId: expect.any(String),
      spoken: false,
    });
    expect(input.value).toBe('');
    fireEvent.click(await screen.findByRole('button', { name: 'Open run' }));
    expect(openRun).toHaveBeenCalledWith(uuid(78));
  });

  it('keeps the draft and starts nothing when Confirm handoff is cancelled', () => {
    const { input } = box('manual');

    send(input, '@Juniper look at the logs');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(handoff).not.toHaveBeenCalled();
    expect(input.value).toBe('@Juniper look at the logs');
  });

  it('in Act hands the job off at once, with no dialog', async () => {
    const { input } = box('act');

    send(input, '@Juniper look at the logs');

    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(handoff).toHaveBeenCalledTimes(1));
    expect(handoff.mock.calls[0]![0]).toMatchObject({ spark: 'Juniper', projectId: null });
    expect((await screen.findByRole('status')).textContent).toContain(
      'Handed a read-only job to Juniper',
    );
  });

  it('never sends a handoff as a message of the user’s', async () => {
    const { input } = box('act');

    send(input, '@Juniper look at the logs');

    await waitFor(() => expect(handoff).toHaveBeenCalledTimes(1));
    expect(queued).not.toHaveBeenCalled();
  });

  it('says so and sends nothing for a Spark that does not exist', () => {
    const { input } = box('act');

    send(input, '@Nobody look at the logs');

    expect(screen.getByRole('alert').textContent).toBe('No Spark called Nobody. Sparks: Juniper.');
    expect(handoff).not.toHaveBeenCalled();
    expect(queued).not.toHaveBeenCalled();
    expect(input.value).toBe('@Nobody look at the logs');
  });

  it('shows the server’s refusal in the dialog and keeps it open', async () => {
    handoff.mockRejectedValue(new Error('No Spark called Juniper. Sparks: none.'));
    const { input } = box('manual');

    send(input, '@Juniper look at the logs');
    fireEvent.click(screen.getByRole('button', { name: 'Hand off' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'No Spark called Juniper. Sparks: none.',
    );
    expect(screen.getByRole('dialog', { name: 'Confirm handoff' })).toBeTruthy();
  });

  it('keeps the draft, the focus and the caret across a visit to a Spark', () => {
    const first = box('manual');
    first.input.focus();
    fireEvent.change(first.input, { target: { value: 'half a thought' } });
    first.input.setSelectionRange(4, 4);
    fireEvent.select(first.input);
    homeSession().focused = true;
    cleanup();

    const second = box('manual');

    expect(second.input.value).toBe('half a thought');
    expect(document.activeElement).toBe(second.input);
    expect(second.input.selectionStart).toBe(4);
  });

  it('in Act starts one handoff when Enter and Send are pressed again before the answer', async () => {
    const answer = deferred<HomeHandoffResult>();
    handoff.mockReturnValue(answer.promise);
    const { input } = box('act');

    send(input, '@Juniper inspect');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(handoff).toHaveBeenCalled());
    await act(async () => answer.resolve(HANDED));
    expect(handoff).toHaveBeenCalledTimes(1);
  });

  it('in Manual starts one handoff when Hand off is pressed twice', async () => {
    const answer = deferred<HomeHandoffResult>();
    handoff.mockReturnValue(answer.promise);
    const { input } = box('manual');

    send(input, '@Juniper inspect');
    const confirm = screen.getByRole('button', { name: 'Hand off' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    await waitFor(() => expect(handoff).toHaveBeenCalled());
    await act(async () => answer.resolve(HANDED));
    expect(handoff).toHaveBeenCalledTimes(1);
  });

  it('keeps what was typed while a handoff was on its way, and remembers it', async () => {
    const answer = deferred<HomeHandoffResult>();
    handoff.mockReturnValue(answer.promise);
    const { input } = box('act');

    send(input, '@Juniper inspect');
    fireEvent.change(input, { target: { value: 'my next message' } });
    await act(async () => answer.resolve(HANDED));

    expect(input.value).toBe('my next message');
    expect(homeSession().draft).toBe('my next message');
    cleanup();
    expect(box('act').input.value).toBe('my next message');
  });

  it('clears the draft when the handoff it sent is answered unchanged', async () => {
    const { input } = box('act');

    send(input, '@Juniper inspect');

    await waitFor(() => expect(input.value).toBe(''));
    expect(homeSession().draft).toBe('');
  });

  it('sends a retry of the same draft under the same id, and a changed draft under a new one', async () => {
    handoff.mockRejectedValueOnce(new Error('The connection was lost.'));
    const { input } = box('act');

    send(input, '@Juniper inspect');
    await screen.findByRole('alert');
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(handoff).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(input.value).toBe(''));
    send(input, '@Juniper inspect the logs');
    await waitFor(() => expect(handoff).toHaveBeenCalledTimes(3));

    const ids = handoff.mock.calls.map(([request]) => request.messageId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('starts the next confirmation with no camp, after a cancel and after a handoff', async () => {
    const { input } = box('manual');
    const pickCamp = () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Camp/ }));
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'spark-outpost' }));
    };

    send(input, '@Juniper first job');
    pickCamp();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    send(input, '@Juniper first job');
    expect(screen.getByRole('dialog').textContent).toContain('A new chat with no camp');

    pickCamp();
    fireEvent.click(screen.getByRole('button', { name: 'Hand off' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    send(input, '@Juniper second job');
    expect(screen.getByRole('dialog').textContent).toContain('A new chat with no camp');
  });

  it('offers Add folder and Clone a repository in the camp picker and picks the new camp', async () => {
    const { input } = box('manual');

    send(input, '@Juniper inspect');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Camp/ }));
    expect(screen.getByRole('menuitem', { name: 'Clone a repository…' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add folder…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hand off' }));

    await waitFor(() => expect(handoff).toHaveBeenCalledTimes(1));
    expect(handoff.mock.calls[0]![0].projectId).toBe(uuid(43));
  });

  it('closes the dialog and asks to send again when the Spark changed after it was chosen', async () => {
    handoff.mockRejectedValue(new ApiError(409, 'Juniper was renamed or removed.'));
    const { input } = box('manual');

    send(input, '@Juniper inspect');
    fireEvent.click(screen.getByRole('button', { name: 'Hand off' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('alert').textContent).toBe('Juniper was renamed or removed.');
    expect(input.value).toBe('@Juniper inspect');
  });

  it('reads the conversation again when the assistant’s turn ends, with only Home on screen', async () => {
    settings.mockResolvedValue({ conversationId: ASSISTANT } as never);
    conversation.mockResolvedValue(chatDetail('running', 1));
    const { client } = box('manual');
    await waitFor(() =>
      expect(client.getQueryData(queryKeys.conversation(ASSISTANT))).toBeDefined(),
    );
    await waitFor(() => expect(client.isFetching()).toBe(0));
    const before = history.mock.calls.length;

    act(() => {
      client.setQueryData(queryKeys.conversation(ASSISTANT), chatDetail('succeeded', 2));
    });

    await waitFor(() => expect(history.mock.calls.length).toBeGreaterThan(before));
  });

  it('marks a dictated handoff as spoken, and the next typed one as not', async () => {
    const { input } = box('act');

    fireEvent.change(input, { target: { value: '@Juniper inspect' } });
    act(() => heard.spoken());
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(input.value).toBe(''));
    send(input, '@Juniper inspect the logs');
    await waitFor(() => expect(handoff).toHaveBeenCalledTimes(2));

    expect(handoff.mock.calls.map(([request]) => request.spoken)).toEqual([true, false]);
  });
});
