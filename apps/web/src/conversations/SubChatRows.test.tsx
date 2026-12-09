// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SUB_CHAT_STATUS_WORDS,
  type ConversationSummary,
  type SubChatStatus,
} from '@spark-outpost/contracts';
import { ChatRow } from './ChatRow.tsx';
import { listedChatIds } from './chat-number-keys.ts';
import { rollUp, tuckDone } from './row-mark.ts';
import { SubChatStatusWord } from './SubChatStatusWord.tsx';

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
});

const chat = (id: string, extra: Partial<ConversationSummary> = {}): ConversationSummary => ({
  id,
  title: id,
  updatedAt: '2026-11-20T10:00:00Z',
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
  ...extra,
});

const PARENT = chat('Checkout rewrite', { subChatCount: 4 });

const sub = (title: string, position: number, status: SubChatStatus): ConversationSummary =>
  chat(title, { parent: { id: PARENT.id, title: PARENT.title }, subChat: { position, status } });

const SUBS = [
  sub('Payments API', 0, 'ready_for_review'),
  sub('Tax tables', 1, 'done'),
  sub('Cart totals', 2, 'needs_you'),
  sub('Old flags', 3, 'done'),
];

const handlers = () => ({
  onMenu: vi.fn(),
  onRename: vi.fn(),
  onRestore: vi.fn(),
  onDelete: vi.fn(),
});

const fixed = { selected: false, renaming: false, sortable: false, settling: false, flash: false };

function Tree({ onOpen }: { onOpen: (id: string) => void }) {
  const [doneShown, setDoneShown] = useState(false);
  return (
    <ul data-testid="list">
      <ChatRow
        chat={PARENT}
        {...fixed}
        index={0}
        onOpen={onOpen}
        {...handlers()}
        tree={{
          subs: SUBS,
          ...tuckDone(SUBS, [], doneShown),
          doneShown,
          rollUp: rollUp(SUBS, []),
          onToggleDone: () => setDoneShown((shown) => !shown),
          renderRow: (row, index) => (
            <ChatRow
              key={row.id}
              chat={row}
              {...fixed}
              index={index}
              nested
              onOpen={onOpen}
              {...handlers()}
            />
          ),
        }}
      />
    </ul>
  );
}

function renderTree() {
  const onOpen = vi.fn();
  render(<Tree onOpen={onOpen} />);
  return { onOpen };
}

const parentRow = () => screen.getByRole('button', { name: /^Checkout rewrite/ });
const doneRow = () => screen.getByRole('button', { name: /^2 done/ });
const subList = () => screen.getByRole('list', { name: 'Sub-chats of Checkout rewrite' });
const subRow = (title: string) =>
  within(subList()).getByRole('button', { name: new RegExp(`^${title}`) });
const listed = () => within(subList()).getAllByRole('listitem');

describe('sub-chat rows', () => {
  it('holds the sub-chats in a labelled list under the lead chat, with no fold control', () => {
    renderTree();
    expect(listed().map((row) => row.dataset.chat)).toEqual(['Payments API', 'Cart totals']);
    expect(parentRow().getAttribute('aria-expanded')).toBeNull();
    expect(screen.queryByRole('button', { name: /sub-chats of Checkout rewrite/ })).toBeNull();
  });

  it('draws each status as a mark and reads its word in the row description', () => {
    renderTree();
    const row = subRow('Payments API');
    expect(row.querySelector('.status-mark')?.getAttribute('data-mark')).toBe('review');
    expect(row.querySelector('.sub-status')).toBeNull();
    expect(row.getAttribute('title')).toContain('Ready for review');
    expect(
      screen.getByRole('button', { name: 'Payments API', description: /^Ready for review/ }),
    ).toBe(row);
    expect(row.textContent).not.toContain('↳');
  });

  it('rolls the sub-chats up on the lead chat and counts them', () => {
    renderTree();
    expect(parentRow().querySelector('.row-roll')?.textContent).toBe(
      ', sub-chats: 1 needs you · 1 ready for review',
    );
    expect(parentRow().textContent).toContain('4 sub-chats');
  });

  it('opens the lead chat from its tab and a sub-chat from its row', () => {
    const { onOpen } = renderTree();
    fireEvent.click(parentRow());
    expect(onOpen).toHaveBeenLastCalledWith('Checkout rewrite');
    fireEvent.click(subRow('Cart totals'));
    expect(onOpen).toHaveBeenLastCalledWith('Cart totals');
  });

  it('tucks the finished sub-chats behind Show and brings them back in plan order', () => {
    renderTree();
    expect(doneRow().getAttribute('aria-expanded')).toBe('false');
    expect(doneRow().textContent).toBe('2 doneShow');
    fireEvent.click(doneRow());
    expect(doneRow().textContent).toBe('2 doneHide');
    expect(listed().map((row) => row.dataset.chat)).toEqual([
      'Payments API',
      'Tax tables',
      'Cart totals',
      'Old flags',
    ]);
  });

  it('moves focus into the tray with Right and back to the lead chat with Left', () => {
    renderTree();
    parentRow().focus();
    fireEvent.keyDown(parentRow(), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(subRow('Payments API'));
    fireEvent.keyDown(subRow('Payments API'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(parentRow());
  });

  it('leaves arrows with a modifier alone', () => {
    renderTree();
    parentRow().focus();
    fireEvent.keyDown(parentRow(), { key: 'ArrowRight', altKey: true });
    expect(document.activeElement).toBe(parentRow());
  });

  it('lists the shown sub-chats for the number keys, in order', () => {
    renderTree();
    expect(listedChatIds(screen.getByTestId('list'))).toEqual([
      'Checkout rewrite',
      'Payments API',
      'Cart totals',
    ]);
  });
});

describe('flattened rows', () => {
  const renderFlat = (row: ConversationSummary) =>
    render(
      <ul>
        <ChatRow chat={row} {...fixed} index={0} onOpen={vi.fn()} {...handlers()} />
      </ul>,
    );

  it('marks a sub-chat with its parent and keeps its status', () => {
    renderFlat(SUBS[0]!);
    const row = screen.getByRole('button', { name: /^Payments API/ });
    expect(row.querySelector('.parent-mark')?.textContent).toBe('↳ , sub-chat of Checkout rewrite');
    expect(row.querySelector('.status-mark')?.getAttribute('data-mark')).toBe('review');
    expect(row.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(row.getAttribute('aria-describedby')!)?.textContent).toContain(
      'Ready for review',
    );
  });

  it('says what a chat was part of once its parent is deleted', () => {
    renderFlat(chat('Search index', { formerParent: { title: 'Catalog cleanup' } }));
    const row = screen.getByRole('button', { name: /^Search index/ });
    expect(row.querySelector('.parent-mark')?.textContent).toBe('· , was part of Catalog cleanup');
  });
});

describe('SubChatStatusWord', () => {
  it('gives every status its own word and an icon', () => {
    for (const status of Object.keys(SUB_CHAT_STATUS_WORDS) as SubChatStatus[]) {
      const { container, unmount } = render(<SubChatStatusWord status={status} />);
      expect(container.textContent).toBe(SUB_CHAT_STATUS_WORDS[status]);
      expect(container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      unmount();
    }
  });
});
