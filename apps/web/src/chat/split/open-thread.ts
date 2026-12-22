import { createContext, useCallback, useContext } from 'react';

export type OpenThread = (threadId: string, parentId: string) => void;

const NONE: readonly string[] = [];

export const OpenThreadContext = createContext<OpenThread | null>(null);
export const OpenThreadIdsContext = createContext<readonly string[]>(NONE);

export function useOpenThread(
  parentId: string | null,
  onOpenChat: (conversationId: string) => void,
): (threadId: string) => void {
  const openThread = useContext(OpenThreadContext);
  return useCallback(
    (threadId: string) => {
      if (openThread && parentId !== null) openThread(threadId, parentId);
      else onOpenChat(threadId);
    },
    [openThread, parentId, onOpenChat],
  );
}

export function useThreadOnScreen(threadId: string): boolean {
  return useContext(OpenThreadIdsContext).includes(threadId);
}
