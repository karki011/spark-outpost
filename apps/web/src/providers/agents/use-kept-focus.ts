import { useEffect, useRef, type RefObject } from 'react';

export function useKeptFocus(
  view: string | null,
  panel: RefObject<HTMLElement | null>,
  fallback: RefObject<HTMLElement | null>,
): void {
  const previous = useRef(view);
  useEffect(() => {
    if (previous.current === view) return;
    previous.current = view;
    if (view !== 'confirm' && document.activeElement !== document.body) return;
    (view === null ? fallback : panel).current?.focus({ preventScroll: view !== 'confirm' });
  }, [view, panel, fallback]);
}
