// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationSummary, LiveThreads } from '@spark-outpost/contracts';
import { ChatRow } from './ChatRow.tsx';
import { OnScreenChat } from './on-screen.ts';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const chat: ConversationSummary = {
  id: '7a1f0c1e-6f0e-4d57-9a3e-0d8a53a7b301',
  title: 'Orders API',
  updatedAt: '2026-10-09T10:00:00Z',
  projectIds: [],
  latestRun: null,
  archivedAt: null,
  pinnedAt: null,
  pinnedOrder: null,
  projectOrder: null,
  unread: false,
  needsInput: false,
  attention: null,
  titleSource: 'message',
  category: null,
};

function renderRow(
  row: ConversationSummary = chat,
  selected = false,
  onScreenId: string | null = null,
  onPrepare?: (id: string) => void,
  extra: { viewed?: boolean; liveThreads?: LiveThreads; campHome?: boolean } = {},
) {
  render(
    <OnScreenChat.Provider value={onScreenId ? [onScreenId] : []}>
      <ul>
        <ChatRow
          chat={row}
          selected={selected}
          renaming={false}
          sortable={false}
          settling={false}
          flash={false}
          index={0}
          onOpen={vi.fn()}
          {...(onPrepare ? { onPrepare } : {})}
          {...extra}
          onMenu={vi.fn()}
          onRename={vi.fn()}
          onRestore={vi.fn()}
          onDelete={vi.fn()}
        />
      </ul>
    </OnScreenChat.Provider>,
  );
}

const finished: ConversationSummary = {
  ...chat,
  seenAt: '2026-10-09T10:00:00Z',
  unread: true,
  latestRun: {
    id: '7a1f0c1e-6f0e-4d57-9a3e-0d8a53a7b302',
    status: 'succeeded',
    error: null,
    step: null,
    provider: null,
    progress: null,
    finishedAt: '2026-10-09T11:00:00Z',
  },
};

const failed: ConversationSummary = {
  ...finished,
  latestRun: { ...finished.latestRun!, status: 'failed', error: 'Rate limit reached' },
};

describe('a camp conversation with threads', () => {
  const row = () => screen.getByRole('button', { name: /^Orders API/ });

  it.each([
    [1, '1 thread needs you'],
    [2, '2 threads need you'],
  ])('is marked and described when %i of them need the user', (needsYou, words) => {
    renderRow(chat, false, null, undefined, {
      liveThreads: { needsYou, working: 0 },
      campHome: true,
    });
    expect(row().querySelector('.status-mark')?.getAttribute('data-mark')).toBe('needs');
    expect(row().title).toContain(words);
    const described = document.getElementById(row().getAttribute('aria-describedby')!);
    expect(described?.textContent).toContain(words);
  });

  it('reads Working, not Done, while its threads work after its own turn ended', () => {
    const lead = { ...finished, unread: false, thread: { position: 0, status: 'done' as const } };
    renderRow(lead, false, null, undefined, { liveThreads: { needsYou: 0, working: 2 } });
    expect(row().querySelector('.status-mark')?.getAttribute('data-mark')).toBe('working');
    expect(row().title).toContain('Working · 2 threads working');
    const described = document.getElementById(row().getAttribute('aria-describedby')!);
    expect(described?.textContent).toContain('Working. 2 threads working');
  });

  it('goes back to Done once every thread settles', () => {
    const lead = { ...finished, unread: false, thread: { position: 0, status: 'done' as const } };
    renderRow(lead);
    expect(row().querySelector('.status-mark')?.getAttribute('data-mark')).toBe('done');
    expect(row().title).not.toContain('Working');
  });

  it('reads as current for its open thread and still shows its own unread result', () => {
    renderRow(finished, true, null, undefined, { viewed: false });
    expect(row().getAttribute('aria-current')).toBe('page');
    expect(row().title).toContain('not opened');
  });
});

describe('ChatRow', () => {
  it('warms only a deliberate focus and cancels preparation on blur or unmount', () => {
    vi.useFakeTimers();
    const prepare = vi.fn();
    renderRow(chat, false, null, prepare);
    const open = screen.getByRole('button', { name: /^Orders API/ });
    vi.spyOn(open, 'matches').mockReturnValue(true);
    fireEvent.focus(open);
    vi.advanceTimersByTime(149);
    expect(prepare).not.toHaveBeenCalled();
    fireEvent.blur(open);
    vi.advanceTimersByTime(200);
    expect(prepare).not.toHaveBeenCalled();
    fireEvent.focus(open);
    vi.advanceTimersByTime(150);
    expect(prepare).toHaveBeenCalledExactlyOnceWith(chat.id);
    fireEvent.focus(open);
    cleanup();
    vi.advanceTimersByTime(200);
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it('does not warm the already selected chat', () => {
    vi.useFakeTimers();
    const prepare = vi.fn();
    renderRow(chat, true, null, prepare);
    const open = screen.getByRole('button', { name: /^Orders API/ });
    vi.spyOn(open, 'matches').mockReturnValue(true);
    fireEvent.focus(open);
    vi.advanceTimersByTime(200);
    expect(prepare).not.toHaveBeenCalled();
  });

  it('reads its parts with one comma and space between them', () => {
    renderRow({
      ...chat,
      sessionType: 'terminal',
      teammate: { id: 't', name: 'Pip', face: { shape: 'round', color: 'ember' } },
    } as ConversationSummary);
    expect(screen.getByRole('button', { name: /^Orders API/ }).getAttribute('aria-label')).toBe(
      'Orders API, Terminal session, with Pip',
    );
  });

  it('shows only the title', () => {
    renderRow();
    const open = screen.getByRole('button', { name: /^Orders API/ });
    expect(open.querySelector('.tt')?.textContent).toBe('Orders API');
    expect(open.querySelector('.sub')).toBeNull();
    expect(screen.getByRole('button', { name: 'Options for Orders API' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move Orders API' })).toBeNull();
  });

  it('draws the state as a mark before the title and says it in the description and the tooltip', () => {
    renderRow(finished);
    const open = screen.getByRole('button', {
      name: 'Orders API',
      description: /^Finished .+, not opened yet$/,
    });
    const mark = open.querySelector('.status-mark');
    expect(mark?.getAttribute('data-mark')).toBe('review');
    expect(mark?.getAttribute('aria-hidden')).toBe('true');
    expect(open.firstElementChild).toBe(mark);
    const tooltip = open.getAttribute('title') ?? '';
    expect(tooltip).toMatch(/^Orders API · Finished .+, not opened yet$/);
    expect(tooltip).not.toContain('New:');
    expect(open.querySelector('.row-line, .row-state, .chat-glyph')).toBeNull();
    cleanup();
    renderRow();
    const quiet = screen.getByRole('button', { name: 'Orders API', description: 'Quiet' });
    expect(quiet.querySelector('.status-mark')?.getAttribute('data-mark')).toBe('quiet');
    expect(quiet.getAttribute('title')).toContain('Orders API · Quiet');
  });

  it('keeps one row element while its status changes', () => {
    const view = (row: ConversationSummary) => (
      <ul>
        <ChatRow
          chat={row}
          selected={false}
          renaming={false}
          sortable={false}
          settling={false}
          flash={false}
          index={0}
          onOpen={vi.fn()}
          onMenu={vi.fn()}
          onRename={vi.fn()}
          onRestore={vi.fn()}
          onDelete={vi.fn()}
        />
      </ul>
    );
    const { rerender } = render(view(chat));
    const before = screen.getByRole('button', { name: /^Orders API/ });
    rerender(view(finished));
    const after = screen.getByRole('button', { name: /^Orders API/ });
    expect(after).toBe(before);
    expect(after.querySelector('.status-mark')?.getAttribute('data-mark')).toBe('review');
  });

  it('names a change since the chat was seen in its description, with no dot', () => {
    renderRow(failed);
    expect(
      screen.getByRole('button', { name: /^Orders API/, description: /New: Couldn’t finish$/ }),
    ).toBeTruthy();
    expect(document.querySelector('.rblob')).toBeNull();
  });

  it('names no change on the chat that is on screen, or on a quiet one', () => {
    renderRow(failed, true, failed.id);
    expect(screen.queryByRole('button', { description: /New:/ })).toBeNull();
    cleanup();
    renderRow();
    expect(screen.queryByRole('button', { description: /New:/ })).toBeNull();
  });

  it('names the change on the selected chat while Settings covers it', () => {
    renderRow(failed, true, null);
    expect(screen.getByRole('button', { description: /New: Couldn’t finish$/ })).toBeTruthy();
  });

  it.each([
    ['open', 'Pull request open'],
    ['draft', 'Draft pull request'],
    ['merged', 'Pull request merged'],
    ['closed', 'Pull request closed'],
  ] as const)('marks a %s pull request after the title and names it', (state, label) => {
    renderRow({ ...chat, pullRequest: state });
    const mark = screen.getByRole('img', { name: label });
    expect(mark.getAttribute('data-pr')).toBe(state);
    expect(mark.closest('.row-title-line')).not.toBeNull();
    expect(screen.getByRole('button', { name: /^Orders API/ }).getAttribute('title')).toContain(
      label,
    );
  });

  it('shows no pull request mark on a chat without one', () => {
    renderRow({ ...chat, pullRequest: null });
    expect(document.querySelector('.row-pr')).toBeNull();
    expect(screen.getByRole('button', { name: /^Orders API/ }).getAttribute('title')).not.toMatch(
      /ull request/,
    );
  });
});
