// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { chat, FE_CHAT, API_CHAT } from '../test/chat-fixtures.ts';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { FlatSessions, PinnedChats } from './SidebarSections.tsx';
afterEach(cleanup);
const chats = [
  chat(FE_CHAT, {
    title: 'Older',
    updatedAt: '2026-10-01',
    attention: {
      kind: 'input',
      title: 'Review',
      agentName: null,
      provider: 'codex',
      approvalId: null,
    },
  }),
  chat(API_CHAT, { title: 'Newer' }),
  chat('archived', { archivedAt: '2026-09-30' }),
];
const props = {
  keep: [],
  searching: false,
  chats,
  projects: new Map(),
  folds: { isOpen: () => true, toggle: vi.fn(), open: vi.fn() },
  renderRow: (item: ConversationSummary) => <li key={item.id}>{item.title}</li>,
};
it('shows recent chats without archived rows then groups by provider', () => {
  const { rerender } = render(<FlatSessions {...props} group="recent" />);
  expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual(['Newer', 'Older']);
  rerender(<FlatSessions {...props} group="provider" />);
  expect(screen.getByRole('region', { name: 'Codex' }).textContent).toContain('Older');
  expect(screen.getByRole('region', { name: 'No provider' }).textContent).toContain('Newer');
});
it('keeps pinned shortcuts hidden until there are pins', () => {
  const { rerender } = render(<PinnedChats {...props} chats={[]} />);
  expect(screen.queryByRole('region')).toBeNull();
  rerender(<PinnedChats {...props} chats={chats.slice(0, 1)} />);
  expect(screen.getByRole('region', { name: 'Pinned chats' }).textContent).toContain('Older');
});
