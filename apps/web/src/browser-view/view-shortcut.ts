import type { KeyboardEvent } from 'react';
import type { BrowserShortcut } from '@spark-outpost/contracts';
import { chromeShortcut, isFindShortcut } from '../browser/pane-shortcuts.ts';

function inTabChat(target: EventTarget): boolean {
  return target instanceof Element && target.closest('.bv-chat') !== null;
}

export function viewShortcut(event: KeyboardEvent<HTMLElement>): BrowserShortcut | null {
  const shortcut = chromeShortcut(event);
  return shortcut && isFindShortcut(shortcut) && inTabChat(event.target) ? null : shortcut;
}
