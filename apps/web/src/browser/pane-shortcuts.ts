import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  browserShortcut,
  browserShortcutEventSchema,
  shortcutTabIndex,
  type BrowserCommand,
  type BrowserPaneTab,
  type BrowserShortcut,
  type BrowserZoomStep,
} from '@spark-outpost/contracts';
import { desktopBrowser } from '../desktop/desktop-bridge.ts';
import { nextFindRequest, type FindRequest, type FindRequestKind } from '../ui/find-request.ts';
import type { ShortcutKeys } from '../ui/Keys.tsx';
import { MAC } from '../ui/shortcuts.ts';
import { sendBrowserCommand, type ApprovalsApi } from './browser-store.ts';
import { closePaneTab } from './pane-open.ts';

export interface PaneKeys {
  shown: ShortcutKeys;
  aria: string;
}

function paneKeys(key: string, shift = false): PaneKeys {
  const label = key === 'BracketLeft' ? '[' : key === 'BracketRight' ? ']' : key;
  const shown = MAC
    ? ['⌘', ...(shift ? ['⇧'] : []), label]
    : ['Ctrl', ...(shift ? ['Shift'] : []), label];
  const aria = [MAC ? 'Meta' : 'Control', ...(shift ? ['Shift'] : []), label].join('+');
  return { shown, aria };
}

export const PANE_KEYS = {
  back: paneKeys('BracketLeft'),
  forward: paneKeys('BracketRight'),
  reload: paneKeys('R'),
  newTab: paneKeys('T'),
  close: paneKeys('W'),
  zoomIn: paneKeys('+'),
  zoomOut: paneKeys('-'),
  zoomReset: paneKeys('0'),
  print: paneKeys('P'),
};

export interface PaneCommands {
  send(command: BrowserCommand): void;
  close(tabId: string): void;
  ask(command: BrowserCommand): Promise<unknown>;
}

export function chatPaneCommands(approvalsApi: ApprovalsApi, chatId: string): PaneCommands {
  return {
    send: (command) => sendBrowserCommand(chatId, command),
    close: (tabId) => void closePaneTab(approvalsApi, chatId, tabId),
    ask: async (command) => desktopBrowser()?.command(chatId, command),
  };
}

export interface PaneShortcutUi {
  focusAddress(): void;
  find(kind: FindRequestKind, text?: string): void;
  copiedUrl(): void;
  newChat?(): void;
  askSpark?(): void;
}

const HISTORY: Partial<Record<BrowserShortcut, 'reload' | 'hard_reload' | 'back' | 'forward'>> = {
  reload: 'reload',
  hard_reload: 'hard_reload',
  back: 'back',
  forward: 'forward',
};

const ZOOM: Partial<Record<BrowserShortcut, BrowserZoomStep>> = {
  zoom_in: 'in',
  zoom_out: 'out',
  zoom_reset: 'reset',
};

const FIND: Partial<Record<BrowserShortcut, FindRequestKind>> = {
  find: 'open',
  find_next: 'next',
  find_previous: 'previous',
  find_selection: 'selection',
};

export function isFindShortcut(shortcut: BrowserShortcut): boolean {
  return FIND[shortcut] !== undefined;
}

export function runPaneShortcut(
  commands: PaneCommands,
  tabs: readonly BrowserPaneTab[],
  shortcut: BrowserShortcut,
  ui: PaneShortcutUi,
  text?: string,
): void {
  const current = tabs.findIndex((tab) => tab.active);
  const tab = tabs[current] ?? null;
  const page = tab !== null && tab.url !== '';
  const history = HISTORY[shortcut];
  const step = ZOOM[shortcut];
  const find = FIND[shortcut];
  if (shortcut === 'new_tab') commands.send({ command: 'new_tab', url: null });
  else if (shortcut === 'reopen_tab') commands.send({ command: 'reopen' });
  else if (shortcut === 'focus_address') ui.focusAddress();
  else if (shortcut === 'new_chat') ui.newChat?.();
  else if (shortcut === 'ask_spark') ui.askSpark?.();
  else if (shortcut === 'close_tab') {
    if (tab) commands.close(tab.id);
  } else if (shortcut === 'copy_url') {
    if (!page) return;
    commands.send({ command: 'copy_url', tabId: tab.id });
    ui.copiedUrl();
  } else if (find) {
    if (find === 'selection' && !text) return;
    if (page && tab.error === null) ui.find(find, text);
  } else if (history) {
    if (page) commands.send({ command: history, tabId: tab.id });
  } else if (step) {
    if (page) commands.send({ command: 'zoom', tabId: tab.id, step });
  } else if (shortcut === 'print') {
    if (page && !tab.driving) commands.send({ command: 'print', tabId: tab.id });
  } else {
    const index = shortcutTabIndex(shortcut, current, tabs.length);
    const target = index === null ? null : tabs[index];
    if (target) commands.send({ command: 'select', tabId: target.id });
  }
}

export function chromeShortcut(event: KeyboardEvent<HTMLElement>): BrowserShortcut | null {
  return browserShortcut(
    {
      code: event.code,
      meta: event.metaKey,
      ctrl: event.ctrlKey,
      shift: event.shiftKey,
      alt: event.altKey,
      composing: event.nativeEvent.isComposing || event.keyCode === 229,
    },
    MAC,
  );
}

export function usePageFinding() {
  const [finding, setFinding] = useState<{ tabId: string; request: FindRequest } | null>(null);
  const findIn =
    (tab: BrowserPaneTab | null): PaneShortcutUi['find'] =>
    (kind, text) => {
      if (!tab) return;
      setFinding((open) => ({
        tabId: tab.id,
        request: nextFindRequest(open?.request ?? null, kind, text),
      }));
    };
  return { finding, findIn, closeFind: () => setFinding(null) };
}

export function usePageShortcuts(
  chatId: string,
  run: (shortcut: BrowserShortcut, text?: string) => void,
  enabled: boolean,
): void {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    const browser = desktopBrowser();
    if (!enabled || !browser) return;
    return browser.onShortcut((raw) => {
      const event = browserShortcutEventSchema.safeParse(raw);
      if (event.success && event.data.chatId === chatId) {
        latest.current(event.data.shortcut, event.data.text);
      }
    });
  }, [chatId, enabled]);
}
