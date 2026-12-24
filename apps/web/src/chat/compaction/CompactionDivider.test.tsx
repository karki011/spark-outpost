// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Compaction } from '@spark-outpost/contracts';
import { CompactionDivider } from './CompactionDivider.tsx';

afterEach(cleanup);

function divider(id: string, initiallyOpen = true) {
  const compaction: Compaction = {
    id,
    method: 'spark',
    runId: null,
    summary: 'Earlier decisions',
    tokensBefore: null,
    tokensAfter: null,
    contextSize: null,
    fromConversationId: 'old-' + id,
    fromTitle: 'Earlier chat',
    createdAt: '2026-12-24T01:00:00Z',
  };
  return (
    <CompactionDivider compaction={compaction} initiallyOpen={initiallyOpen} onOpenChat={vi.fn()} />
  );
}

it('resets the handoff expansion for a different cached chat while retaining the same chat’s choice', () => {
  const ui = render(divider('first'));
  const button = (name: string) => ui.getByRole('button', { name });
  fireEvent.click(button('Hide summary'));
  ui.rerender(divider('first'));
  expect(button('View summary').getAttribute('aria-expanded')).toBe('false');
  ui.rerender(divider('second'));
  expect(button('Hide summary').getAttribute('aria-expanded')).toBe('true');
  ui.rerender(divider('third', false));
  expect(button('View summary').getAttribute('aria-expanded')).toBe('false');
});
