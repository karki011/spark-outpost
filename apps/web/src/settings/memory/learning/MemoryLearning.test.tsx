// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MEMORY_LEARNING_LIMITS,
  type MemoryLearnedEntry,
  type MemoryLearningState,
} from '@spark-outpost/contracts';
import {
  juniper,
  result,
  serve,
  withClient,
  workspace,
  type Call,
} from '../../../memory/memory-test-support.tsx';
import { uuid } from '../../../sparks-page/spark-test-support.ts';
import { MemoryLearning } from './MemoryLearning.tsx';

const SHORT = 'Keep replies short.';
const BULLETS = 'Use bullet points for lists.';
const LABEL = 'Learn formatting preferences automatically';

function entry(n: number, extra: Partial<MemoryLearnedEntry> = {}): MemoryLearnedEntry {
  return {
    id: uuid(8100 + n),
    target: { kind: 'about_me' },
    text: SHORT,
    paused: null,
    learnedAt: '2026-12-14T08:00:00.000Z',
    operationId: uuid(8200 + n),
    undoUntil: '2099-01-01T00:00:00.000Z',
    evidence: [
      {
        conversationId: 'chat-1',
        title: 'Tidy the release notes',
        messageId: `m${n}`,
        quote: 'Always keep replies short',
        at: '2026-12-13T10:00:00.000Z',
      },
    ],
    ...extra,
  };
}

const FOR_JUNIPER = entry(2, {
  target: { kind: 'spark', sparkId: juniper.id, name: 'Juniper' },
  text: BULLETS,
  paused: 'stale',
  undoUntil: null,
});

function stateOf(facts: Partial<MemoryLearningState> = {}): MemoryLearningState {
  const entries = facts.entries ?? [entry(1), FOR_JUNIPER];
  const paused = entries.filter((one) => one.paused).length;
  return {
    suggestionsEnabled: true,
    enabled: true,
    provider: 'claude',
    model: 'Haiku',
    limits: MEMORY_LEARNING_LIMITS,
    saved: 4,
    learned: entries.length - paused,
    paused,
    full: false,
    entries,
    ...facts,
  };
}

const REVIEWED = {
  historyEnabled: true,
  enabled: true,
  since: '2026-12-01T08:00:00.000Z',
  reviewing: false,
  waitingOn: null,
  lastReviewedAt: '2026-12-14T08:00:00.000Z',
  chatsReadToday: 3,
  suggestions: [],
  dismissed: 0,
};

function fakeServer(start: MemoryLearningState, kept: 'added' | 'secret' = 'added') {
  let state = start;
  const without = (id: string) =>
    stateOf({ ...state, entries: state.entries.filter((one) => one.id !== id) });
  return serve((call: Call) => {
    const path = call.url.replace(/^.*\/api\/memory/, '');
    const id = /learning\/([^/]+?)(?:\/keep)?$/.exec(path)?.[1];
    if (path.startsWith('/suggestions')) return { body: REVIEWED };
    if (path.endsWith('/undo')) {
      const undone = state.entries.find((one) => path.includes(one.operationId ?? 'none'));
      if (undone) state = without(undone.id);
      return { body: { operationId: result().operationId, outcome: 'undone' } };
    }
    if (path === '/learning/setting') {
      const body = call.body as { enabled: boolean; noticed?: boolean };
      if (body.enabled && !body.noticed) return { status: 409, body: { error: 'Read first.' } };
      state = { ...state, enabled: body.enabled };
    } else if (path === '/learning' && call.method === 'DELETE') {
      state = stateOf({ ...state, entries: [] });
    } else if (id && path.endsWith('/keep')) {
      if (kept === 'added') state = without(id);
      return { body: { result: result({ outcome: kept }), state } };
    } else if (id && call.method === 'DELETE') {
      state = without(id);
    }
    return { body: state };
  });
}

function show(onOpenChat = vi.fn()) {
  workspace();
  render(withClient(<MemoryLearning onOpenChat={onOpenChat} />).tree);
  return onOpenChat;
}

const card = async (text: string) => (await screen.findByText(text)).closest('li') as HTMLLIElement;
const sent = (calls: Call[]) =>
  calls
    .filter((call) => call.method !== 'GET')
    .map((call) => `${call.method} ${call.url.replace(/^.*\/api\/memory/, '')}`);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('automatic learning', () => {
  it('keeps the switch off and disabled until Suggest things to remember is on', async () => {
    fakeServer(stateOf({ suggestionsEnabled: false, enabled: false, entries: [] }));
    show();
    const toggle = await screen.findByRole('switch', { name: LABEL });
    expect(toggle).toHaveProperty('disabled', true);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(/Turn on Suggest things to remember to use this\./)).toBeTruthy();
    expect(screen.queryByText(/Learned lines/)).toBeNull();
  });

  it('shows what leaves the computer before turning on, and sends nothing on Cancel', async () => {
    const calls = fakeServer(stateOf({ enabled: false, entries: [] }));
    show();
    fireEvent.click(await screen.findByRole('switch', { name: LABEL }));
    const notice = within(screen.getByRole('group', { name: 'Before you turn this on' }));
    expect(
      notice.getByText(/to Claude \(Haiku\)\. Automatic learning sends nothing more\./),
    ).toBeTruthy();
    expect(notice.getByText(/after 3 requests on 2 different days.*in 2 camps/)).toBeTruthy();
    expect(notice.getByText(/up to 10 learned lines, 100 in all/)).toBeTruthy();
    expect(notice.getByText(/up to 3 learned lines.*90 days is paused/)).toBeTruthy();
    expect(notice.getByText(/never approves or allows anything/)).toBeTruthy();
    fireEvent.click(notice.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('group', { name: 'Before you turn this on' })).toBeNull();
    expect(sent(calls)).toEqual([]);

    fireEvent.click(screen.getByRole('switch', { name: LABEL }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText('Nothing learned yet.')).toBeTruthy();
    expect(sent(calls)).toEqual(['PUT /learning/setting']);
    const put = calls.find((call) => call.method === 'PUT')!;
    expect(put.body).toEqual({ enabled: true, noticed: true });
  });

  it('marks each line Learned or Paused in words, with where it goes and what was typed', async () => {
    fakeServer(stateOf());
    const onOpenChat = show();
    expect(await screen.findByText('4 saved lines · 1 learned · 1 paused')).toBeTruthy();
    const mine = within(await card(SHORT));
    expect(mine.getByText('About me')).toBeTruthy();
    expect(mine.getByText('Learned')).toBeTruthy();
    expect(mine.getByText('Always keep replies short').tagName).toBe('BLOCKQUOTE');
    fireEvent.click(mine.getByRole('button', { name: 'Open chat: Tidy the release notes' }));
    expect(onOpenChat).toHaveBeenCalledWith('chat-1');
    const hers = within(await card(BULLETS));
    expect(hers.getByText('Juniper')).toBeTruthy();
    expect(hers.getByText('Paused')).toBeTruthy();
    expect(hers.getByText('No new request in 90 days, so it is not sent.')).toBeTruthy();
    expect(hers.queryByRole('button', { name: /^Undo/ })).toBeNull();
  });

  it('says learned lines are not sent while the switch is off, and still lists them', async () => {
    fakeServer(stateOf({ enabled: false }));
    show();
    const mine = within(await card(SHORT));
    expect(mine.getByText('Not sent while automatic learning is off.')).toBeTruthy();
    expect(mine.getByRole('button', { name: `Remove: ${SHORT}` })).toBeTruthy();
  });

  it('undoes, removes and removes all after a confirmation', async () => {
    const calls = fakeServer(stateOf());
    show();
    fireEvent.click(
      within(await card(SHORT)).getByRole('button', { name: `Undo learning: ${SHORT}` }),
    );
    await waitFor(() => expect(screen.queryByText(SHORT)).toBeNull());
    expect(document.activeElement?.textContent).toBe('Learned lines (1)');

    fireEvent.click(screen.getByRole('button', { name: 'Remove all learned lines' }));
    const confirm = within(screen.getByRole('group', { name: 'Remove all learned lines' }));
    expect(
      confirm.getByText('Remove 1 learned line? Spark will not learn them again.'),
    ).toBeTruthy();
    fireEvent.click(confirm.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove all learned lines' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove all' }));
    expect(await screen.findByText('Nothing learned yet.')).toBeTruthy();
    expect(sent(calls)).toEqual([`POST /commands/${uuid(8201)}/undo`, 'DELETE /learning']);
  });

  it('saves an edited line as the user’s own, once per attempt', async () => {
    const calls = fakeServer(stateOf());
    show();
    const mine = within(await card(SHORT));
    fireEvent.click(mine.getByRole('button', { name: `Edit: ${SHORT}` }));
    const field = mine.getByLabelText('Line to save for About me') as HTMLInputElement;
    expect(field.value).toBe(SHORT);
    expect(mine.getByText('Saving makes this your own line.')).toBeTruthy();
    fireEvent.change(field, { target: { value: 'Keep replies under five lines' } });
    fireEvent.click(mine.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByText(SHORT)).toBeNull());
    const keep = calls.find((call) => call.url.endsWith('/keep'))!;
    expect(keep.body).toMatchObject({ text: 'Keep replies under five lines' });
    expect(screen.getByRole('status').textContent).toBe('Saved as your line');
  });

  it('keeps the line and says why when the edit cannot be saved', async () => {
    fakeServer(stateOf(), 'secret');
    show();
    const mine = within(await card(SHORT));
    fireEvent.click(mine.getByRole('button', { name: `Edit: ${SHORT}` }));
    fireEvent.click(mine.getByRole('button', { name: 'Save' }));
    expect((await mine.findByRole('alert')).textContent).toBe(
      'Remove sensitive information before saving.',
    );
    expect(screen.getByText(BULLETS)).toBeTruthy();
  });
});
