import { useEffect, useRef } from 'react';

export function useArrivalFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const active = document.activeElement;
    if (active && active !== document.body) return;
    ref.current?.focus({ preventScroll: true });
  }, []);
  return ref;
}
