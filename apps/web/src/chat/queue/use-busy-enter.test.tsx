// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Approval } from '@spark-outpost/contracts';
import { approvalSummary } from '../status/pending-summary.ts';
import { createStatusStore } from '../status/status-store.ts';
import { useBusyEnter } from './use-busy-enter.ts';

function shown(action: string) {
  const approval = { kind: 'spark_action', payload: { sparkAction: { action } } } as Approval;
  return { id: action, order: '1', summary: approvalSummary(approval, 'A card') };
}

it('sends at once from the moment a sign-in card is on screen until it is answered', () => {
  const store = createStatusStore();
  const { result } = renderHook(() => useBusyEnter(store, 'queue', 0));
  act(() => store.register(shown('open_page')));
  expect(result.current).toBe('queue');
  act(() => store.register(shown('browser_handoff')));
  expect(result.current).toBe('now');
  act(() => store.unregister('browser_handoff'));
  expect(result.current).toBe('queue');
});
