import { useEffect, useRef } from 'react';

export function useFocusOnOpen<T extends HTMLElement>(enabled: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const active = document.activeElement;
    const lost = active === null || active === document.body;
    if (enabled && lost) ref.current?.focus({ preventScroll: true });
  }, [enabled]);
  return ref;
}
