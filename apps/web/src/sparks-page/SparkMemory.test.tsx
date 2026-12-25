// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SparkMemoryLine, SparkMemoryView } from '@spark-outpost/contracts';
import { useChatRequests } from '../app/chat-request.ts';
import { useMemoryPageOpener } from '../memory/memory-route.ts';
import {
  juniper,
  line,
  memoryView,
  result,
  serve,
  withClient,
  workspace,
  type Call,
} from '../memory/memory-test-support.tsx';
import { SparkMemory } from './SparkMemory.tsx';
import { uuid } from './spark-test-support.ts';

const MEMORY = `/api/teammates/${juniper.id}/memory`;
const CHAT = uuid(2001);

function ChatOpens({ opened }: { opened: string[] }) {
  useChatRequests((id) => opened.push(id));
  return null;
}

type Reply = { status?: number; body: unknown };

function show(start: SparkMemoryView, change: (call: Call) => Reply = () => ({ body: start })) {
  workspace();
  const calls = serve((call) => (call.method === 'GET' ? { body: start } : change(call)));
  const opened: string[] = [];
  const { tree } = withClient(
    <>
      <ChatOpens opened={opened} />
      <SparkMemory spark={juniper} />
    </>,
  );
  render(tree);
  return { calls, opened };
}

const section = () => screen.findByRole('region', { name: 'What Juniper remembers' });
const changes = (calls: Call[]) => calls.filter((call) => call.method !== 'GET');
const many = (count: number): SparkMemoryLine[] =>
  Array.from({ length: count }, (_, index) => line(index + 1));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a Spark’s Memory', () => {
  it('says how many suggestions wait and opens the Memory page to review them', async () => {
    const opened = vi.fn();
    function Opener() {
      useMemoryPageOpener(opened);
      return null;
    }
    show({ ...memoryView([]), suggestions: 2 });
    render(<Opener />);
    const region = await section();
    await within(region).findByText('2 suggestions waiting for Juniper.');
    fireEvent.click(within(region).getByRole('button', { name: 'Review in Memory' }));
    expect(opened).toHaveBeenCalledOnce();
  });

  it('keeps an unsaved new line and an unsaved edit when the page is left and opened again', async () => {
    workspace();
    serve(() => ({ body: memoryView([line(1)]) }));
    const { client } = withClient(null);
    const page = () => (
      <QueryClientProvider client={client}>
        <SparkMemory spark={juniper} />
      </QueryClientProvider>
    );
    const first = render(page());
    const adding = () => screen.findByRole('textbox', { name: 'Add a line for Juniper' });
    fireEvent.change(await adding(), { target: { value: 'we ship on Thu' } });
    fireEvent.click(screen.getByRole('button', { name: `Edit: ${line(1).text}` }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit line' }), {
      target: { value: 'half an edit' },
    });
    first.unmount();
    render(page());
    expect(await adding()).toHaveProperty('value', 'we ship on Thu');
    const editing = screen.getByRole('textbox', { name: 'Edit line' });
    expect(editing).toHaveProperty('value', 'half an edit');
    expect(document.activeElement).not.toBe(editing);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: `Edit: ${line(1).text}` })).toBeTruthy();
  });

  describe('a save that finishes after the page is left and opened again', () => {
    type Sent = { body: { text: string; operationId?: string; revision?: number } };

    async function leaveWhileSaving() {
      workspace();
      let view = memoryView([line(1)]);
      serve(() => ({ body: view }));
      const quick = globalThis.fetch;
      const sent: (Sent & { answer: (body: unknown, status?: number) => void })[] = [];
      vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) =>
        (init.method ?? 'GET') === 'GET'
          ? quick(input, init)
          : new Promise<Response>((resolve) => {
              sent.push({
                body: JSON.parse(String(init.body)) as Sent['body'],
                answer: (body, status = 200) =>
                  resolve(new Response(JSON.stringify(body), { status })),
              });
            }),
      );
      const { client } = withClient(null);
      const page = () => (
        <QueryClientProvider client={client}>
          <SparkMemory spark={juniper} />
        </QueryClientProvider>
      );
      const first = render(page());
      fireEvent.change(await adding(), { target: { value: 'we ship on Thu' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
      fireEvent.click(screen.getByRole('button', { name: `Edit: ${line(1).text}` }));
      fireEvent.change(editing(), { target: { value: 'a better line' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(sent).toHaveLength(2));
      first.unmount();
      render(page());
      expect((await adding()).value).toBe('we ship on Thu');
      expect(editing().value).toBe('a better line');
      const stored = (text: string, revision: number) =>
        (view = memoryView([line(1, { text, revision })]));
      const settled = () => waitFor(() => expect(client.isMutating()).toBe(0));
      return { sent, stored, settled };
    }

    const adding = () =>
      screen.findByRole<HTMLInputElement>('textbox', { name: 'Add a line for Juniper' });
    const editing = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Edit line' });
    const alerts = () => screen.queryAllByRole('alert').map((entry) => entry.textContent);

    it('clears the new line and closes the edit', async () => {
      const { sent, stored } = await leaveWhileSaving();
      const view = stored('a better line', 2);
      sent[0]!.answer({ result: result({ outcome: 'added' }), view });
      sent[1]!.answer({ outcome: 'saved', reason: null, revision: 2, view });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit line' })).toBeNull());
      await waitFor(async () => expect((await adding()).value).toBe(''));
    });

    it('keeps newer text, on the revision its own save made', async () => {
      const { sent, stored, settled } = await leaveWhileSaving();
      fireEvent.change(await adding(), { target: { value: 'another line' } });
      fireEvent.change(editing(), { target: { value: 'an even better line' } });
      const view = stored('someone else wrote this', 3);
      sent[0]!.answer({ result: result({ outcome: 'added' }), view });
      sent[1]!.answer({ outcome: 'saved', reason: null, revision: 2, view });
      await settled();
      expect((await adding()).value).toBe('another line');
      expect(editing().value).toBe('an even better line');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(sent).toHaveLength(3));
      expect(sent[2]!.body).toEqual({ text: 'an even better line', revision: 2 });
    });

    it('still warns about a conflict before replacing the newer line', async () => {
      const { sent, stored } = await leaveWhileSaving();
      const view = stored('someone else wrote this', 2);
      sent[1]!.answer({ outcome: 'conflict', reason: null, revision: null, view });
      const warning =
        'This line changed while you were editing. It now says “someone else wrote this”. Save again to replace it with your text.';
      await waitFor(() => expect(alerts()).toEqual([warning]));
      fireEvent.change(editing(), { target: { value: 'mine' } });
      expect(alerts()).toEqual([warning]);
    });

    it('leaves a line that was cancelled and opened again out of the earlier answer', async () => {
      const { sent, stored, settled } = await leaveWhileSaving();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(screen.getByRole('button', { name: `Edit: ${line(1).text}` }));
      const view = stored('someone else wrote this', 2);
      sent[1]!.answer({ outcome: 'conflict', reason: null, revision: null, view });
      sent[0]!.answer({ result: result({ outcome: 'added' }), view });
      await settled();
      expect(editing().value).toBe(line(1).text);
      expect(alerts()).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(sent).toHaveLength(3));
      expect(sent[2]!.body.revision).toBe(line(1).revision);
    });

    it('keeps the answer of a second add when the first one answers late', async () => {
      const { sent, stored } = await leaveWhileSaving();
      fireEvent.change(await adding(), { target: { value: 'a second line' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
      await waitFor(() => expect(sent).toHaveLength(3));
      const view = stored(line(1).text, 1);
      sent[2]!.answer({ result: result({ outcome: 'duplicate' }), view });
      const refused = 'Juniper already remembers this.';
      await waitFor(() => expect(alerts()).toEqual([refused]));
      sent[0]!.answer({ error: 'Spark could not save that.' }, 500);
      sent[1]!.answer({ error: 'No.' }, 500);
      await waitFor(() => expect(alerts()).toContain('No.'));
      expect(alerts()).toContain(refused);
      expect(alerts()).not.toContain('Spark could not save that.');
      expect((await adding()).value).toBe('a second line');
    });

    it('says why an add failed and tries the same add again', async () => {
      const { sent, settled } = await leaveWhileSaving();
      sent[0]!.answer({ error: 'Spark could not save that.' }, 500);
      await waitFor(() => expect(alerts()).toEqual(['Spark could not save that.']));
      sent[1]!.answer({ error: 'No.' }, 500);
      await settled();
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
      await waitFor(() => expect(sent).toHaveLength(3));
      expect(sent[2]!.body).toEqual(sent[0]!.body);
    });
  });

  it('says how to teach it when nothing is remembered', async () => {
    show(memoryView([]));
    const region = await section();
    await within(region).findByText(
      'Nothing yet. Type “Juniper, remember …” in any chat, or add a line here.',
    );
    expect(within(region).queryByText(/waiting for Juniper/)).toBeNull();
    expect(region.textContent).toContain('0 of 20 lines · 0 of 1,500 characters');
    expect(region.textContent).toContain('Sent to Juniper in every camp');
  });

  it('lists each line with where it came from, and opens the chat', async () => {
    const { opened } = show(
      memoryView([
        line(1, {
          text: 'We ship on Thursdays',
          source: 'chat',
          conversationId: CHAT,
          conversationTitle: 'Release plan',
        }),
        line(2, { text: 'Lead with severity' }),
        line(3, { text: 'Use tabs', source: 'chat' }),
      ]),
    );
    const rows = await within(await section()).findAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('We ship on ThursdaysFrom ‘Release plan’'),
      expect.stringContaining('Lead with severityYou added this'),
      expect.stringContaining('Use tabsChat unavailable'),
    ]);
    fireEvent.click(within(rows[0]!).getByRole('button', { name: 'Open the chat ‘Release plan’' }));
    expect(opened).toEqual([CHAT]);
    expect((await section()).textContent).toContain('3 of 20 lines · 46 of 1,500 characters');
  });

  it('says in words that a secret-looking line is not sent', async () => {
    show(memoryView([line(1, { text: 'token sk-live-123', held: true })]));
    const row = await within(await section()).findByRole('listitem');
    expect(row.textContent).toContain('Looks like a secret, so it is not sent to Juniper.');
    expect(row.querySelector('svg')).toBeTruthy();
  });

  it('adds a line, clears the field and keeps focus in it', async () => {
    const added = memoryView([line(1, { text: 'We ship on Thursdays' })]);
    const { calls } = show(memoryView([]), () => ({ body: { result: result(), view: added } }));
    const field = await screen.findByLabelText<HTMLInputElement>('Add a line for Juniper');
    field.focus();
    fireEvent.change(field, { target: { value: 'We ship on Thursdays' } });
    fireEvent.submit(field.form!);
    await within(await section()).findByRole('listitem');
    expect(field.value).toBe('');
    expect(document.activeElement).toBe(field);
    const [post] = changes(calls);
    expect(post).toMatchObject({
      method: 'POST',
      url: MEMORY,
      body: { text: 'We ship on Thursdays' },
    });
    expect(screen.getByRole('status').textContent).toBe('Added');
  });

  it.each([
    ['duplicate', null, 'Juniper already remembers this.'],
    ['full', null, 'Juniper’s memory is full. Remove or shorten a line first.'],
    ['secret', null, 'Remove sensitive information before saving.'],
    ['invalid', 'too_long', 'That is over 200 characters. Shorten it and save again.'],
  ] as const)(
    'keeps the typed line and says why when adding answers %s',
    async (outcome, reason, words) => {
      show(memoryView([]), () => ({
        body: {
          result: result({ outcome, reason, lineId: null, undoUntil: null }),
          view: memoryView([]),
        },
      }));
      const field = await screen.findByLabelText<HTMLInputElement>('Add a line for Juniper');
      fireEvent.change(field, { target: { value: 'We ship on Thursdays' } });
      fireEvent.submit(field.form!);
      expect((await screen.findByRole('alert')).textContent).toBe(words);
      expect(field.value).toBe('We ship on Thursdays');
    },
  );

  it('edits a line in place and returns focus to its Edit button', async () => {
    const before = memoryView([line(1, { text: 'We ship on Thursdays', revision: 3 })]);
    const after = memoryView([line(1, { text: 'We ship on Fridays', revision: 4 })]);
    const { calls } = show(before, () => ({
      body: { outcome: 'saved', reason: null, revision: 4, view: after },
    }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit: We ship on Thursdays' }));
    const field = screen.getByLabelText<HTMLInputElement>('Edit line');
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: 'We ship on Fridays' } });
    expect(screen.getByText('18 of 200')).toBeTruthy();
    fireEvent.submit(field.form!);
    const edit = await screen.findByRole('button', { name: 'Edit: We ship on Fridays' });
    await waitFor(() => expect(document.activeElement).toBe(edit));
    expect(changes(calls)[0]).toMatchObject({
      method: 'PATCH',
      url: `${MEMORY}/${before.lines[0]!.id}`,
      body: { text: 'We ship on Fridays', revision: 3 },
    });
  });

  it('shows the newer text on a conflict, keeps the draft, and saves over it when asked', async () => {
    const before = memoryView([line(1, { text: 'We ship on Thursdays', revision: 1 })]);
    const newer = memoryView([line(1, { text: 'We ship on Wednesdays', revision: 2 })]);
    const mine = memoryView([line(1, { text: 'We ship on Fridays', revision: 3 })]);
    let tries = 0;
    const { calls } = show(before, () => {
      tries += 1;
      return tries === 1
        ? { body: { outcome: 'conflict', reason: null, revision: null, view: newer } }
        : {
            body: { outcome: 'saved', reason: null, revision: mine.lines[0]!.revision, view: mine },
          };
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit: We ship on Thursdays' }));
    const field = screen.getByLabelText<HTMLInputElement>('Edit line');
    fireEvent.change(field, { target: { value: 'We ship on Fridays' } });
    fireEvent.submit(field.form!);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This line changed while you were editing. It now says “We ship on Wednesdays”. Save again to replace it with your text.',
    );
    expect(field.value).toBe('We ship on Fridays');
    fireEvent.submit(field.form!);
    await screen.findByRole('button', { name: 'Edit: We ship on Fridays' });
    expect(changes(calls)[1]!.body).toEqual({ text: 'We ship on Fridays', revision: 2 });
  });

  it('Escape cancels an edit without saving', async () => {
    const { calls } = show(memoryView([line(1, { text: 'We ship on Thursdays' })]));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit: We ship on Thursdays' }));
    const field = screen.getByLabelText<HTMLInputElement>('Edit line');
    fireEvent.change(field, { target: { value: 'Something else' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    const edit = screen.getByRole('button', { name: 'Edit: We ship on Thursdays' });
    await waitFor(() => expect(document.activeElement).toBe(edit));
    expect(changes(calls)).toEqual([]);
  });

  it('removes a line and moves focus to the next one, then to the add field', async () => {
    const two = memoryView([line(1, { text: 'First' }), line(2, { text: 'Second' })]);
    let left = two;
    const { calls } = show(two, (call) => {
      left = memoryView(left.lines.filter((entry) => !call.url.endsWith(entry.id)));
      return { body: left };
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove: First' }));
    const next = await screen.findByRole('button', { name: 'Edit: Second' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit: First' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(next));
    expect(screen.getByRole('status').textContent).toBe('Removed');
    fireEvent.click(screen.getByRole('button', { name: 'Remove: Second' }));
    const field = await screen.findByLabelText('Add a line for Juniper');
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(changes(calls).map((call) => call.method)).toEqual(['DELETE', 'DELETE']);
  });

  it('says Full in words and stops adding when every line is used', async () => {
    show(memoryView(many(20)));
    const region = await section();
    await within(region).findAllByRole('listitem');
    expect(region.textContent).toContain('Full · 20 of 20 lines');
    expect(region.textContent).toContain('Remove a line to add another.');
    expect(screen.getByLabelText<HTMLInputElement>('Add a line for Juniper').disabled).toBe(true);
  });

  it('shows a failed load with a way to try again', async () => {
    workspace();
    let fail = true;
    serve(() =>
      fail ? { status: 500, body: { error: 'Database is away.' } } : { body: memoryView([]) },
    );
    render(withClient(<SparkMemory spark={juniper} />).tree);
    expect((await screen.findByRole('alert')).textContent).toContain('Database is away.');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(/Nothing yet\./);
  });
});
