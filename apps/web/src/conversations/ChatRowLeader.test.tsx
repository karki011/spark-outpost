// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationSummary, TeammateTag } from '@spark-outpost/contracts';
import { chat, FE_CHAT } from '../test/chat-fixtures.ts';
import { ChatRow } from './ChatRow.tsx';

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

const JUNIPER: TeammateTag = {
  id: '0e000000-0000-4000-8000-000000000001',
  name: 'Juniper',
  role: 'Tech lead',
  face: { shape: 'sun', color: 'gold' },
};
const DORA: TeammateTag = { ...JUNIPER, id: '0e000000-0000-4000-8000-000000000002', name: 'Dora' };

function renderRow(row: ConversationSummary, leader: TeammateTag | null, campHome = false) {
  const noop = vi.fn();
  return render(
    <ul>
      <ChatRow
        chat={row}
        leader={leader}
        campHome={campHome}
        selected={false}
        renaming={false}
        sortable={false}
        settling={false}
        flash={false}
        index={0}
        onOpen={noop}
        onMenu={noop}
        onRename={noop}
        onRestore={noop}
        onDelete={noop}
      />
    </ul>,
  );
}

const row = () => screen.getByRole('button', { name: /^Orders/ });

describe('a thread row in a camp with a leader', () => {
  it('shows the leader’s face and names the leader in its label and tooltip', () => {
    const { container } = renderRow(chat(FE_CHAT, { title: 'Orders' }), JUNIPER);
    expect(container.querySelectorAll('.rface .tm-face')).toHaveLength(1);
    expect(row().getAttribute('aria-label')).toContain('Led by Juniper');
    expect(row().getAttribute('title')).toContain('Led by Juniper');
  });

  it('keeps the row’s own Spark when the chat was started with one', () => {
    renderRow(chat(FE_CHAT, { title: 'Orders', teammate: DORA }), JUNIPER);
    expect(row().getAttribute('aria-label')).toContain('with Dora');
    expect(row().getAttribute('aria-label')).not.toContain('Led by');
  });

  it('shows the leader, not a linked Spark, on the camp conversation', () => {
    renderRow(chat(FE_CHAT, { title: 'Orders', teammate: DORA }), JUNIPER, true);
    expect(row().getAttribute('aria-label')).toContain('Led by Juniper');
    expect(row().getAttribute('aria-label')).not.toContain('with Dora');
    expect(row().getAttribute('title')).not.toContain('with Dora');
  });

  it('shows no face and no leader in a camp with no leader', () => {
    const { container } = renderRow(chat(FE_CHAT, { title: 'Orders' }), null);
    expect(container.querySelector('.rface')).toBeNull();
    expect(row().getAttribute('aria-label')).not.toContain('Led by');
  });
});
