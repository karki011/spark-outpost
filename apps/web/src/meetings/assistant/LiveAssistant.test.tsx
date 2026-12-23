// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantView } from '@spark-outpost/contracts';
import { MEETING_ID, lines, mockFetch, newClient } from '../meetings-test-support.tsx';
import { LiveAssistant } from './LiveAssistant.tsx';

const capture = vi.hoisted(() => vi.fn());
const upload = vi.hoisted(() => vi.fn());
vi.mock('../../chat/attachments/capture-screenshot.ts', () => ({
  canCaptureScreen: () => true,
  captureScreenshot: capture,
}));
vi.mock('../use-meetings.ts', () => ({ useAttachFiles: () => ({ mutate: upload }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
});

const SCREEN_REQUEST = {
  requestId: '22222222-2222-4222-8222-222222222222',
  state: 'waiting' as const,
};

async function show(surface: 'phone' | 'desktop' | 'island', over: Partial<AssistantView> = {}) {
  const view: AssistantView = {
    id: MEETING_ID,
    title: 'Design review',
    startedAt: new Date().toISOString(),
    lines: lines(1, 2),
    words: [{ speaker: 'others', text: 'Any objections?', startMs: 3600 }],
    files: [{ id: 'brief', name: 'brief.pdf' }],
    goal: 'Agree on timing',
    userNotes: 'Deadline Friday',
    busy: false,
    partial: '',
    error: null,
    mode: 'auto',
    pauseMs: 650,
    phoneOnly: false,
    screenRequest: null,
    entries: [
      {
        id: 'a',
        question: 'Who decided?',
        answer: 'The design team',
        createdAt: new Date().toISOString(),
      },
    ],
    ...over,
  };
  const calls = mockFetch(({ method }) => (method === 'POST' ? null : view));
  const client = newClient();
  const tree = render(
    <QueryClientProvider client={client}>
      <div className="isl">
        <LiveAssistant surface={surface} />
      </div>
    </QueryClientProvider>,
  );
  if (surface === 'desktop') await screen.findByRole('button', { name: 'Phone only' });
  else await screen.findByText('Recording');
  const update = (next: Partial<AssistantView>) =>
    act(async () => {
      Object.assign(view, next);
      await client.invalidateQueries({ queryKey: ['meeting-assistant'] });
      await new Promise((resolve) => setTimeout(resolve));
    });
  return {
    ...tree,
    update,
    actions: () => calls.filter((c) => c.method === 'POST').map((c) => c.body),
  };
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

describe('Live meeting assistant', () => {
  it.each(['phone', 'desktop', 'island'] as const)(
    'uses typed guidance only for a suggested reply on %s',
    async (surface) => {
      const { actions } = await show(surface);
      const input = screen.getByRole('textbox') as HTMLInputElement;
      fireEvent.change(input, { target: { value: 'Keep it short' } });
      expect(screen.getByRole('button', { name: 'Ask' })).toBeTruthy();
      click('Suggest a reply');
      await waitFor(() => expect(input.value).toBe(''));
      expect(actions()).toEqual([
        {
          id: MEETING_ID,
          action: {
            kind: 'suggestReply',
            guidance: 'Keep it short',
            requestId: expect.any(String),
          },
        },
      ]);
      click('Suggest a reply');
      await waitFor(() =>
        expect(actions()[1]).toMatchObject({ action: { kind: 'suggestReply', guidance: '' } }),
      );
    },
  );
  it('keeps questions, transcript and context on the same meeting when asking from a phone', async () => {
    const { actions } = await show('phone');
    expect(screen.getByText('The design team')).toBeTruthy();
    click('Transcript');
    expect(screen.getByText('Any objections?')).toBeTruthy();
    expect(screen.getByText('line 2')).toBeTruthy();
    click('Context · 1');
    expect(screen.getByText('brief.pdf')).toBeTruthy();
    expect(screen.getByText('Deadline Friday')).toBeTruthy();
    const ask = screen.getByRole('textbox');
    fireEvent.change(ask, { target: { value: 'When is it due?' } });
    click('Ask');
    await waitFor(() =>
      expect(actions()).toEqual([
        {
          id: MEETING_ID,
          action: { kind: 'ask', question: 'When is it due?', requestId: expect.any(String) },
        },
      ]),
    );
    expect(screen.getByText('The design team')).toBeTruthy();
  });
  it('keeps phone-only answers and transcript off the Island, including when a screenshot is requested', async () => {
    const { actions } = await show('island', { phoneOnly: true, screenRequest: SCREEN_REQUEST });
    expect(screen.queryByText('The design team')).toBeNull();
    expect(screen.queryByText('Design review')).toBeNull();
    expect(screen.queryByText('Transcript')).toBeNull();
    expect(capture).not.toHaveBeenCalled();
    click('Dismiss');
    await waitFor(() =>
      expect(actions()).toEqual([
        {
          id: MEETING_ID,
          action: {
            kind: 'dismissScreen',
            requestId: SCREEN_REQUEST.requestId,
            added: false,
          },
        },
      ]),
    );
  });
  it('only requests a screenshot from a paired phone', async () => {
    const { actions } = await show('phone', { phoneOnly: true });
    expect(screen.queryByRole('button', { name: 'Phone only' })).toBeNull();
    click('Screen');
    await waitFor(() =>
      expect(actions()).toEqual([
        { id: MEETING_ID, action: { kind: 'requestScreen', requestId: expect.any(String) } },
      ]),
    );
    expect(capture).not.toHaveBeenCalled();
  });
  it('never attaches the preview before approval and releases discarded frames', async () => {
    const revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:preview', revokeObjectURL: revoke });
    const file = new File(['slide'], 'slides.png', { type: 'image/png' });
    capture.mockResolvedValue(file);
    await show('desktop');
    for (const choice of ['Discard', 'Add to context']) {
      click('Screen');
      click('Choose screen');
      await screen.findByAltText('Screenshot preview');
      expect(upload).not.toHaveBeenCalled();
      click(choice);
    }
    expect(revoke).toHaveBeenCalledWith('blob:preview');
    expect(upload).toHaveBeenCalledWith(file, expect.anything());
  });
  it('answers a request that arrives while the screenshot is being added', async () => {
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:preview', revokeObjectURL: vi.fn() });
    capture.mockResolvedValue(new File(['slide'], 'slides.png', { type: 'image/png' }));
    const { actions, update } = await show('desktop');
    click('Screen');
    click('Choose screen');
    await screen.findByAltText('Screenshot preview');
    click('Add to context');
    await update({ screenRequest: SCREEN_REQUEST });
    act(() => upload.mock.calls[0]?.[1].onSuccess());
    await waitFor(() =>
      expect(actions()).toEqual([
        {
          id: MEETING_ID,
          action: { kind: 'dismissScreen', requestId: SCREEN_REQUEST.requestId, added: true },
        },
      ]),
    );
  });
  it('supports long pauses and changing the automatic mode', async () => {
    const { actions } = await show('phone');
    click('Pause · 0.65 s');
    click('Long · 2 s');
    await waitFor(() =>
      expect(actions()).toEqual([{ id: MEETING_ID, action: { kind: 'configure', pauseMs: 2000 } }]),
    );
    click('Auto Q&A');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Listen only' }).hasAttribute('disabled')).toBe(
        false,
      ),
    );
    click('Listen only');
    await waitFor(() =>
      expect(actions().at(-1)).toEqual({
        id: MEETING_ID,
        action: { kind: 'configure', mode: 'listen' },
      }),
    );
  });
  it('restores Island opacity on unmount and requires a second click to stop', async () => {
    const { container, unmount, actions } = await show('island');
    const island = container.querySelector<HTMLElement>('.isl');
    click('Island opacity');
    fireEvent.change(screen.getByRole('slider'), { target: { value: '95' } });
    expect(island?.style.getPropertyValue('--island')).toContain('95%');
    click('Stop');
    expect(actions()).toEqual([]);
    click('Stop recording');
    await waitFor(() => expect(actions()).toEqual([{ id: MEETING_ID, action: { kind: 'stop' } }]));
    unmount();
    expect(island?.style.getPropertyValue('--island')).toBe('');
  });

  it('keeps listen-only sessions silent while allowing transcript access', async () => {
    const { actions } = await show('phone', { mode: 'listen' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More detail' })).toBeNull();
    click('Transcript');
    expect(screen.getByText('Any objections?')).toBeTruthy();
    expect(actions()).toEqual([]);
  });
  it('shows the full partial answer and cancels the reply without stopping recording', async () => {
    const partial = 'That change is reversible. '.repeat(100).trim();
    const { actions } = await show('island', { busy: true, partial });
    expect(screen.getByText(partial)).toBeTruthy();
    click('Cancel');
    await waitFor(() =>
      expect(actions()).toEqual([{ id: MEETING_ID, action: { kind: 'cancel' } }]),
    );
  });

  it('uses the main meeting controls on desktop and still offers local screenshot review when private', async () => {
    const { container } = await show('desktop', { phoneOnly: true, screenRequest: SCREEN_REQUEST });
    expect(container.querySelector('.mt-assist')?.getAttribute('data-hidden')).toBe('true');
    for (const name of ['Stop', 'Transcript', 'Context · 1'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByText('Recording')).toBeNull();
    expect(screen.queryByText('Design review')).toBeNull();
    click('Review');
    expect(screen.getByText('Choose screen')).toBeTruthy();
    expect(capture).not.toHaveBeenCalled();
  });

  it('credits automatic questions to other speakers even when the mode changes', async () => {
    const { container } = await show('desktop', {
      mode: 'assist',
      entries: [
        {
          id: 'auto:2',
          question: 'Any issues?',
          answer: 'None found.',
          createdAt: new Date().toISOString(),
        },
      ],
    });
    expect(container.querySelector('article .mt-assist-meta')?.textContent).toContain('Others');
  });
});

it('keeps desktop panes hidden until privacy is known, including on failure', async () => {
  mockFetch(() => undefined);
  const { container } = render(
    <QueryClientProvider client={newClient()}>
      <LiveAssistant surface="desktop" />
    </QueryClientProvider>,
  );
  const section = container.querySelector('.mt-assist');
  expect(section?.getAttribute('data-hidden')).toBe('true');
  await screen.findByRole('alert');
  expect(section?.getAttribute('data-hidden')).toBe('true');
});

describe('while the server does not answer', () => {
  function live(
    status: () => number,
    over: Partial<AssistantView> = {},
    surface: 'phone' | 'desktop' = 'phone',
  ) {
    const view = {
      id: MEETING_ID,
      title: 'Design review',
      startedAt: new Date().toISOString(),
      lines: [],
      words: [],
      files: [],
      goal: '',
      userNotes: '',
      busy: false,
      partial: '',
      error: null,
      mode: 'assist',
      pauseMs: 650,
      phoneOnly: false,
      screenRequest: null,
      entries: [],
      ...over,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify(status() === 200 ? view : { error: 'Not now' }), {
            status: status(),
            headers: { 'content-type': 'application/json' },
          }),
        ),
      ),
    );
    const client = newClient();
    const tree = () =>
      render(
        <QueryClientProvider client={client}>
          <LiveAssistant surface={surface} />
        </QueryClientProvider>,
      );
    return { client, tree };
  }

  it('keeps the draft through a failed refresh, and drops the meeting once access ends', async () => {
    let status = 200;
    const { client, tree } = live(() => status);
    tree();
    const input = await screen.findByRole<HTMLInputElement>('textbox');
    fireEvent.change(input, { target: { value: 'Half a question' } });
    status = 500;
    await client.invalidateQueries({ queryKey: ['meeting-assistant'] });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('textbox')).toBe(input);
    expect(input.value).toBe('Half a question');
    status = 403;
    await client.invalidateQueries({ queryKey: ['meeting-assistant'] });
    await waitFor(() => expect(screen.queryByText('Design review')).toBeNull());
    expect(screen.queryByRole('textbox')).toBeNull();
    status = 500;
    await client.invalidateQueries({ queryKey: ['meeting-assistant'] });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Design review')).toBeNull();
  });

  it('hides the meeting on the Mac while it cannot check Phone only', async () => {
    let status = 200;
    const { client, tree } = live(
      () => status,
      {
        goal: '',
        entries: [{ id: 'a', question: 'Who decided?', answer: 'Design', createdAt: '' }],
      },
      'desktop',
    );
    const { container } = tree();
    const panel = () => container.querySelector('.mt-assist')?.getAttribute('data-hidden');
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Half a question' } });
    expect(panel()).toBeNull();
    status = 500;
    await client.invalidateQueries({ queryKey: ['meeting-assistant'] });
    await waitFor(() => expect(screen.queryByText('Who decided?')).toBeNull());
    expect(panel()).toBe('true');
    status = 200;
    await client.invalidateQueries({ queryKey: ['meeting-assistant'] });
    expect(await screen.findByText('Who decided?')).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('Half a question');
  });

  it('gives the draft back when the panel is opened again', async () => {
    const { tree } = live(() => 200);
    const first = tree();
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Half a question' } });
    first.unmount();
    tree();
    expect((await screen.findByRole<HTMLInputElement>('textbox')).value).toBe('Half a question');
  });
});
