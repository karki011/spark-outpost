import { useEffect, useState, type RefObject } from 'react';

function chatOf(target: EventTarget | null): string | null {
  if (!(target instanceof HTMLElement)) return null;
  return target.closest<HTMLElement>('[data-chat]')?.dataset.chat ?? null;
}

export function useFocusedChat(listRef: RefObject<HTMLElement | null>): string | null {
  const [focused, setFocused] = useState<string | null>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const onFocusIn = (event: FocusEvent) => setFocused(chatOf(event.target));
    const leftList = () => document.hasFocus() && !list.contains(document.activeElement);
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget) {
        if (!list.contains(event.relatedTarget as Node)) setFocused(null);
        return;
      }
      queueMicrotask(() => {
        if (leftList()) setFocused(null);
      });
    };
    list.addEventListener('focusin', onFocusIn);
    list.addEventListener('focusout', onFocusOut);
    return () => {
      list.removeEventListener('focusin', onFocusIn);
      list.removeEventListener('focusout', onFocusOut);
    };
  }, [listRef]);
  return focused;
}
