import { useEffect } from 'react';

type Listener = (conversationId: string) => void;

const listeners = new Set<Listener>();

export function requestChatFind(conversationId: string): void {
  for (const listener of listeners) listener(conversationId);
}

export function useChatFindRequest(conversationId: string, onRequest: () => void): void {
  useEffect(() => {
    const listener: Listener = (requested) => {
      if (requested === conversationId) onRequest();
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [conversationId, onRequest]);
}
