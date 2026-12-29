import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

function composerNear(node: HTMLElement | null): HTMLTextAreaElement | null {
  for (let at = node?.parentElement ?? null; at; at = at.parentElement) {
    const box = at.querySelector<HTMLTextAreaElement>('.composer textarea');
    if (box) return box;
  }
  return null;
}

export function useFocusLoss(onLost: () => void) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    return () => {
      if (node && document.activeElement === node) onLost();
    };
  }, [onLost]);
  return ref;
}

export function useFocusKept(
  wrap: RefObject<HTMLElement | null>,
  toggle: RefObject<HTMLElement | null>,
  bandStays: boolean,
): () => void {
  const stays = useRef(bandStays);
  useLayoutEffect(() => {
    stays.current = bandStays;
  });
  const noteLost = useCallback(() => {
    queueMicrotask(() => {
      const next = stays.current ? toggle.current : composerNear(wrap.current);
      next?.focus();
    });
  }, [toggle, wrap]);
  return noteLost;
}
