// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MemorySuggestion, MemorySuggestionsState } from '@spark-outpost/contracts';
import {
  juniper,
  result,
  serve,
  withClient,
  workspace,
  type Call,
} from '../../../memory/memory-test-support.tsx';
import { uuid } from '../../../sparks-page/spark-test-support.ts';
import { MemorySuggestions } from './MemorySuggestions.tsx';

const SHORT = 'Always keep pull request summaries short';
const SEVERITY = 'Always lead reviews with the highest severity finding';

function suggestion(n: number, extra: Partial<MemorySuggestion> = {}): MemorySuggestion {
  return {
    id: uuid(8000 + n),
    target: { kind: 'about_me' },
    text: SHORT,
    createdAt: '2026-12-14T08:00:00.000Z',
    expiresAt: '2027-01-13T08:00:00.000Z',
    conflict: null,
    replaces: null,
    evidence: [
      {
        conversationId: 'chat-1',
        title: 'Tidy the release notes',
        messageId: `m${n}`,
        quote: `${SHORT}.`,
        at: '2026-12-13T10:00:00.000Z',
      },
    ],
    ...extra,
  };
}

const FOR_JUNIPER = suggestion(2, {
  target: { kind: 'spark', sparkId: juniper.id, name: 'Juniper' },
  text: SEVERITY,
  conflict: 'suggestion',
});

const EMOJI = 'Please use emoji';
const UPDATE = suggestion(3, {
  text: EMOJI,
  replaces: { lineId: uuid(7300), text: 'Never use emoji' },
});

function stateOf(facts: Partial<MemorySuggestionsState> = {}): MemorySuggestionsState {
  return {
    historyEnabled: true,
    enabled: true,
    since: '2026-12-01T08:00:00.000Z',
    reviewing: false,
    waitingOn: null,
    lastReviewedAt: '2026-12-14T08:00:00.000Z',
    chatsReadToday: 3,
    suggestions: [suggestion(1), FOR_JUNIPER],
    dismissed: 0,
    ...facts,
  };
}

function fakeServer(
  start: MemorySuggestionsState,
  outcome: 'added' | 'updated' | 'full' = 'added',
) {
  let state = start;
  const without = (id: string) => state.suggestions.filter((entry) => entry.id !== id);
  return serve((call: Call) => {
    const path = call.url.replace(/^.*\/api\/memory/, '');
    const id = /suggestions\/([^/]+)\/(accept|dismiss)$/.exec(path)?.[1];
    if (path.endsWith('/undo'))
      return { body: { operationId: result().operationId, outcome: 'undone' } };
    if (path === '/suggestions/setting') {
      state = { ...state, enabled: (call.body as { enabled: boolean }).enabled };
    }
    if (path === '/suggestions/review') state = { ...state, reviewing: true };
    if (path === '/suggestions/dismissed') state = { ...state, dismissed: 0 };
    if (id && path.endsWith('/dismiss')) {
      state = { ...state, suggestions: without(id), dismissed: state.dismissed + 1 };
    }
    if (id && path.endsWith('/accept')) {
      const target = state.suggestions.find((entry) => entry.id === id)!.target;
      if (outcome !== 'full') state = { ...state, suggestions: without(id) };
      return {
        body: {
          result: result({
            outcome,
            target: target.kind === 'spark' ? target : { kind: 'about_me' },
          }),
          state,
        },
      };
    }
    return { body: state };
  });
}

function show(onOpenChat = vi.fn()) {
  workspace();
  render(withClient(<MemorySuggestions onOpenChat={onOpenChat} />).tree);
  return onOpenChat;
}

const card = async (text: string) => (await screen.findByText(text)).closest('li') as HTMLLIElement;
const sent = (calls: Call[]) =>
  calls.map((call) => `${call.method} ${call.url.replace('/api/memory/suggestions', '')}`);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('memory suggestions', () => {
  it('keeps the switch off and disabled until Learn from past chats is on', async () => {
    fakeServer(stateOf({ historyEnabled: false, enabled: false, suggestions: [] }));
    show();
    const toggle = await screen.findByRole('switch', { name: 'Suggest things to remember' });
    expect(toggle).toHaveProperty('disabled', true);
    expect(screen.getByText(/Turn on Learn from past chats to use this\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Review now' })).toBeNull();
  });

  it('lists each suggestion with where it goes, what was typed and a conflict', async () => {
    fakeServer(stateOf());
    const onOpenChat = show();
    const mine = within(await card(SHORT));
    expect(mine.getByText('About me')).toBeTruthy();
    expect(mine.getByText(`${SHORT}.`).tagName).toBe('BLOCKQUOTE');
    fireEvent.click(mine.getByRole('button', { name: 'Open chat: Tidy the release notes' }));
    expect(onOpenChat).toHaveBeenCalledWith('chat-1');
    const hers = within(await card(SEVERITY));
    expect(hers.getByText('Juniper')).toBeTruthy();
    expect(hers.getByText('This goes against another suggestion.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Suggestions (2)' })).toBeTruthy();
    expect(screen.getByText(/Last looked .* · 3 chats read today\./)).toBeTruthy();
  });

  it('accepts a suggestion, shows the receipt and undoes it', async () => {
    const calls = fakeServer(stateOf());
    show();
    fireEvent.click(
      within(await card(SEVERITY)).getByRole('button', {
        name: `Accept for Juniper: ${SEVERITY}`,
      }),
    );
    const undo = await screen.findByRole('button', { name: 'Undo remembering for Juniper' });
    expect(screen.queryByText(SEVERITY)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Suggestions (1)' }));
    expect(calls.at(-1)!.body).toEqual({ operationId: expect.any(String) });
    fireEvent.click(undo);
    await screen.findByText('Not remembered');
    expect(sent(calls)).toEqual([
      'GET ',
      `POST /${FOR_JUNIPER.id}/accept`,
      expect.stringMatching(/^POST \/api\/memory\/commands\/.+\/undo$/),
    ]);
  });

  it('offers an update of a saved line, sends that line and undoes the change', async () => {
    const calls = fakeServer(stateOf({ suggestions: [UPDATE] }), 'updated');
    show();
    const update = within(await card(EMOJI));
    expect(update.getByText('Updates your line “Never use emoji”')).toBeTruthy();
    fireEvent.click(update.getByRole('button', { name: `Update for About me: ${EMOJI}` }));
    const undo = await screen.findByRole('button', { name: 'Undo the change about you' });
    expect(screen.getByText('Updated a line about you')).toBeTruthy();
    expect(calls.at(-1)!.body).toEqual({
      operationId: expect.any(String),
      lineId: uuid(7300),
    });
    fireEvent.click(undo);
    await screen.findByText('Change undone');
  });

  it('saves an edited line and keeps the card when it cannot be saved', async () => {
    const calls = fakeServer(stateOf(), 'full');
    show();
    const mine = within(await card(SHORT));
    fireEvent.click(mine.getByRole('button', { name: `Edit: ${SHORT}` }));
    const input = mine.getByLabelText('Line to save for About me');
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: 'Keep summaries to three lines' } });
    fireEvent.click(mine.getByRole('button', { name: 'Save' }));
    expect((await mine.findByRole('alert')).textContent).toBe(
      'About me is full, so this wasn’t saved.',
    );
    expect(calls.at(-1)!.body).toEqual({
      operationId: expect.any(String),
      text: 'Keep summaries to three lines',
    });
    expect(screen.getByText(SHORT)).toBeTruthy();
    fireEvent.click(mine.getByRole('button', { name: 'Cancel' }));
    expect(mine.getByRole('button', { name: `Accept for About me: ${SHORT}` })).toBeTruthy();
  });

  it('dismisses a suggestion and can offer dismissed ones again', async () => {
    const calls = fakeServer(stateOf());
    show();
    fireEvent.click(within(await card(SHORT)).getByRole('button', { name: `Dismiss: ${SHORT}` }));
    await screen.findByText('1 suggestion set aside and not offered again.');
    expect(screen.queryByText(SHORT)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Offer them again' }));
    await waitFor(() => expect(screen.queryByText(/set aside/)).toBeNull());
    expect(sent(calls).slice(1)).toEqual([
      `POST /${suggestion(1).id}/dismiss`,
      'DELETE /dismissed',
    ]);
  });

  it('reviews when asked and says what it is waiting for', async () => {
    const calls = fakeServer(stateOf({ suggestions: [], lastReviewedAt: null }));
    show();
    expect(await screen.findByText('Spark has not looked yet.')).toBeTruthy();
    expect(screen.getByText('No suggestions right now.')).toBeTruthy();
    const review = screen.getByRole('button', { name: 'Review now' });
    fireEvent.click(review);
    await screen.findByText('Reading chats…');
    expect(review).toHaveProperty('disabled', true);
    expect(sent(calls)).toContain('POST /review');
  });
});
