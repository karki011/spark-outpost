import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  browserAvailable,
  closeBrowserTab,
  dismissAgentOpened,
  knownTabs,
  useAgentOpened,
  useChatBrowser,
  useHandoff,
  type ApprovalsApi,
} from './browser-store.ts';

const STORAGE_KEY = 'spark-outpost.browser-pane.open';
const REMEMBERED_CHATS = 100;

function readSaved(): readonly string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(saved)) return [];
    return saved.filter((id): id is string => typeof id === 'string').slice(-REMEMBERED_CHATS);
  } catch {
    return [];
  }
}

function save(chats: readonly string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
  } catch {
    return;
  }
}

let openChats: readonly string[] | null = null;
const listeners = new Set<() => void>();

function current(): readonly string[] {
  openChats ??= readSaved();
  return openChats;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function browserPaneOpen(chatId: string): boolean {
  return current().includes(chatId);
}

export function setBrowserPaneOpen(chatId: string, open: boolean): void {
  if (browserPaneOpen(chatId) === open) return;
  const others = current().filter((id) => id !== chatId);
  openChats = (open ? [...others, chatId] : others).slice(-REMEMBERED_CHATS);
  save(openChats);
  for (const listener of listeners) listener();
}

const closingLast = new Map<string, string>();

export async function closePaneTab(
  approvalsApi: ApprovalsApi,
  chatId: string,
  tabId: string,
): Promise<void> {
  const tabs = knownTabs(chatId);
  if (tabs.length === 1 && tabs[0]?.id === tabId) closingLast.set(chatId, tabId);
  await closeBrowserTab(approvalsApi, chatId, tabId);
}

function useBrowserPaneOpen(chatId: string): boolean {
  return useSyncExternalStore(subscribe, () => browserPaneOpen(chatId));
}

export interface BrowserPaneChoice {
  open: boolean;
  setOpen(open: boolean): void;
}

export function useBrowserPane(chatId: string): BrowserPaneChoice | null {
  const open = useBrowserPaneOpen(chatId);
  const agentOpened = useAgentOpened(chatId);
  const handoff = useHandoff(chatId);
  const { tabs } = useChatBrowser(chatId);

  useEffect(() => {
    const closing = closingLast.get(chatId);
    if (closing === undefined || tabs.some((tab) => tab.id === closing)) return;
    closingLast.delete(chatId);
    if (tabs.length > 0) return;
    setBrowserPaneOpen(chatId, false);
    dismissAgentOpened(chatId);
  }, [chatId, tabs]);

  useEffect(() => {
    if (agentOpened || handoff) setBrowserPaneOpen(chatId, true);
  }, [chatId, agentOpened, handoff]);

  return useMemo(() => {
    if (!browserAvailable()) return null;
    return {
      open,
      setOpen(next) {
        setBrowserPaneOpen(chatId, next);
        if (!next) dismissAgentOpened(chatId);
      },
    };
  }, [chatId, open]);
}
