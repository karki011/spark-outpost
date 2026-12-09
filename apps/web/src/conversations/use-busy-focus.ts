import { useLayoutEffect, useRef, type FocusEvent } from 'react';

interface HeldRow {
  chatId: string;
  index: number;
}

function heldRow(target: EventTarget, ids: readonly string[]): HeldRow | null {
  if (!(target instanceof HTMLElement)) return null;
  const chatId = target.dataset.busyChat;
  if (!chatId) return null;
  const index = ids.indexOf(chatId);
  return index === -1 ? null : { chatId, index };
}

export function useBusyFocus(ids: readonly string[]) {
  const listRef = useRef<HTMLUListElement>(null);
  const headRef = useRef<HTMLButtonElement>(null);
  const held = useRef<HeldRow | null>(null);
  useLayoutEffect(() => {
    const lost = held.current;
    if (!lost) return;
    const index = ids.indexOf(lost.chatId);
    if (index !== -1) {
      held.current = { chatId: lost.chatId, index };
      return;
    }
    held.current = null;
    if (document.activeElement !== document.body && document.activeElement !== null) return;
    const next = ids[Math.min(lost.index, ids.length - 1)];
    const row = next
      ? listRef.current?.querySelector<HTMLElement>(`[data-busy-chat="${CSS.escape(next)}"]`)
      : null;
    (row ?? headRef.current)?.focus();
  }, [ids]);

  return {
    listRef,
    headRef,
    onFocus: (event: FocusEvent<HTMLElement>) => {
      held.current = heldRow(event.target, ids);
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (event.relatedTarget) held.current = null;
    },
  };
}
