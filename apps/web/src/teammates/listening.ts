import { useEffect, useSyncExternalStore, type RefObject } from 'react';

const typingIn = new Set<string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function setTyping(conversationId: string, typing: boolean): void {
  if (typingIn.has(conversationId) === typing) return;
  if (typing) typingIn.add(conversationId);
  else typingIn.delete(conversationId);
  for (const listener of listeners) listener();
}

export function useTypingTo(
  conversationId: string,
  draft: string,
  input: RefObject<HTMLElement | null>,
): void {
  const hasText = draft.trim().length > 0;
  useEffect(() => {
    const box = input.current;
    if (!box) return;
    const sync = () => setTyping(conversationId, hasText && document.activeElement === box);
    sync();
    box.addEventListener('focus', sync);
    box.addEventListener('blur', sync);
    return () => {
      box.removeEventListener('focus', sync);
      box.removeEventListener('blur', sync);
    };
  }, [conversationId, hasText, input]);
  useEffect(() => () => setTyping(conversationId, false), [conversationId]);
}

export function useListening(conversationId: string): boolean {
  return useSyncExternalStore(subscribe, () => typingIn.has(conversationId));
}
