// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useMapHidden } from './use-map-hidden.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('waits for desktop visibility and resumes only when both window and page are visible', () => {
  let report!: (visible: boolean) => void;
  const unsubscribe = vi.fn();
  vi.stubGlobal('sparkDesktop', {
    viewing: {
      onScreenChange(listener: typeof report) {
        report = listener;
        return unsubscribe;
      },
    },
  });
  const { result, unmount } = renderHook(useMapHidden);
  expect(result.current).toBe(true);
  act(() => report(true));
  expect(result.current).toBe(false);
  act(() => report(false));
  expect(result.current).toBe(true);
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    report(true);
  });
  expect(result.current).toBe(true);
  visibility.mockReturnValue('visible');
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(result.current).toBe(false);
  unmount();
  expect(unsubscribe).toHaveBeenCalledOnce();
});
