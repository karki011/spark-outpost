import type { Input } from 'electron';
import {
  BROWSER_FIND_MAX,
  BROWSER_FOCUS_SHORTCUTS,
  browserShortcut,
  type BrowserCommand,
  type BrowserShortcut,
  type ShortcutChord,
} from '@spark-outpost/contracts';
import { readPageSelection } from './selection-menu.ts';
import type { PaneTab } from './tab.ts';

const MENU_SHORTCUTS: ReadonlySet<BrowserShortcut> = new Set([
  'close_tab',
  'reload',
  'hard_reload',
  'zoom_in',
  'zoom_out',
  'zoom_reset',
  'print',
]);

const MAC_MENU_SHORTCUTS: ReadonlySet<BrowserShortcut> = new Set([
  'find',
  'find_next',
  'find_previous',
  'find_selection',
]);

export function chordOf(input: Input): ShortcutChord {
  return {
    code: input.code,
    meta: input.meta,
    ctrl: input.control,
    shift: input.shift,
    alt: input.alt,
    composing: input.isComposing,
  };
}

export function paneShortcutOf(input: Input): BrowserShortcut | null {
  const mac = process.platform === 'darwin';
  const shortcut = browserShortcut(chordOf(input), mac);
  if (!shortcut || MENU_SHORTCUTS.has(shortcut)) return null;
  return mac && MAC_MENU_SHORTCUTS.has(shortcut) ? null : shortcut;
}

export class PageFinds {
  private readonly running = new Set<string>();

  note(action: BrowserCommand): void {
    if (action.command === 'find') this.running.add(action.tabId);
    if (action.command === 'stop_find') this.running.delete(action.tabId);
  }

  asksForText(tabId: string, shortcut: BrowserShortcut): boolean {
    const step = shortcut === 'find_next' || shortcut === 'find_previous';
    return step && !this.running.has(tabId);
  }
}

interface PageShortcutRoute {
  finds: PageFinds;
  focusWindow(): void;
  log(line: string): void;
  send(pressed: { shortcut: BrowserShortcut; text?: string }): void;
}

async function selectionToFind(tab: PaneTab): Promise<string> {
  const { cdp } = await tab.ensure();
  const [line = ''] = (await readPageSelection(cdp)).trim().split(/[\r\n]/, 1);
  return line.trimEnd().slice(0, BROWSER_FIND_MAX);
}

export function routePageShortcut(
  tab: PaneTab,
  shortcut: BrowserShortcut,
  route: PageShortcutRoute,
): void {
  if (shortcut === 'find_selection') {
    if (tab.picking) return;
    selectionToFind(tab)
      .then((text) => {
        if (text !== '') route.send({ shortcut, text });
      })
      .catch((error: Error) => route.log(`Could not read the page selection: ${error.message}`));
    return;
  }
  if (BROWSER_FOCUS_SHORTCUTS.has(shortcut) || route.finds.asksForText(tab.id, shortcut)) {
    route.focusWindow();
  }
  route.send({ shortcut });
}
