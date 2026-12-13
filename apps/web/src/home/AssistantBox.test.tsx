// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistantActs, AssistantIdentity } from '@spark-outpost/contracts';
import type * as AssistantModule from '../api/assistant.ts';
import { assistantApi } from '../api/assistant.ts';
import type * as IslandModule from '../island/island-api.ts';
import { queueApi } from '../chat/queue/queue-api.ts';
import { openWorkflowRun } from '../crew-flows/run-route.ts';
import { sparkView, uuid } from '../sparks-page/spark-test-support.ts';
import { AssistantBox } from './AssistantBox.tsx';
import { homeSession, resetHomeSession } from './home-session.ts';

vi.mock('../api/assistant.ts', async (original) => {
  const actual = await original<typeof AssistantModule>();
  return {
    ...actual,
    assistantApi: {
      ...actual.assistantApi,
      history: vi.fn(async () => ({ exchanges: [], topics: [], older: null })),
      settings: vi.fn(async () => ({ conversationId: null })),
      handoff: vi.fn(),
    },
  };
});
vi.mock('../island/island-api.ts', async (original) => {
  const actual = await original<typeof IslandModule>();
  return { ...actual, islandApi: { ...actual.islandApi, assistant: vi.fn(async () => ASSISTANT) } };
});
vi.mock('../crew-flows/run-route.ts', () => ({ openWorkflowRun: vi.fn() }));
vi.mock('../chat/queue/queue-api.ts', () => ({ queueApi: { add: vi.fn(async () => null) } }));
vi.mock('../api/chat-detail.ts', () => ({ invalidateChatDetail: vi.fn(async () => undefined) }));

const ASSISTANT = '00000000-0000-4000-8000-00000000a551';
const NOVA: AssistantIdentity = { name: 'Nova', face: null };
const JUNIPER = sparkView('Juniper');
const CAMPS = [{ id: uuid(42), name: 'spark-outpost' }];
const handoff = vi.mocked(assistantApi.handoff);
const queued = vi.mocked(queueApi.add);
const openRun = vi.mocked(openWorkflowRun);

beforeEach(() => {
  resetHomeSession();
  handoff.mockReset();
  handoff.mockResolvedValue({
    sparkName: 'Juniper',
    conversationId: uuid(77),
    workflowRunId: uuid(78),
  });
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
  return { onOpenId, input: screen.getByRole('textbox') as HTMLTextAreaElement };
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
      spark: 'Juniper',
      request: 'Review the retry change in #612',
      projectId: CAMPS[0]!.id,
      messageId: expect.any(String),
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
});
