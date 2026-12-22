import { z } from 'zod';
import { BROWSER_FIND_MAX } from './browser.ts';

export const BROWSER_SHORTCUTS = [
  'copy_url',
  'new_tab',
  'close_tab',
  'reopen_tab',
  'focus_address',
  'reload',
  'hard_reload',
  'back',
  'forward',
  'tab_1',
  'tab_2',
  'tab_3',
  'tab_4',
  'tab_5',
  'tab_6',
  'tab_7',
  'tab_8',
  'last_tab',
  'next_tab',
  'previous_tab',
  'find',
  'find_next',
  'find_previous',
  'find_selection',
  'new_chat',
  'ask_spark',
  'zoom_in',
  'zoom_out',
  'zoom_reset',
  'print',
] as const;
export type BrowserShortcut = (typeof BROWSER_SHORTCUTS)[number];

export const browserShortcutEventSchema = z.object({
  chatId: z.uuid(),
  shortcut: z.enum(BROWSER_SHORTCUTS),
  text: z.string().max(BROWSER_FIND_MAX).optional(),
});
export type BrowserShortcutEvent = z.infer<typeof browserShortcutEventSchema>;

export const BROWSER_FOCUS_SHORTCUTS: ReadonlySet<BrowserShortcut> = new Set([
  'new_tab',
  'focus_address',
  'find',
  'new_chat',
  'ask_spark',
]);

export interface ShortcutChord {
  code: string;
  meta: boolean;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  composing: boolean;
}

const PLAIN: Record<string, BrowserShortcut> = {
  KeyT: 'new_tab',
  KeyW: 'close_tab',
  KeyL: 'focus_address',
  KeyR: 'reload',
  KeyF: 'find',
  BracketLeft: 'back',
  BracketRight: 'forward',
  Digit1: 'tab_1',
  Digit2: 'tab_2',
  Digit3: 'tab_3',
  Digit4: 'tab_4',
  Digit5: 'tab_5',
  Digit6: 'tab_6',
  Digit7: 'tab_7',
  Digit8: 'tab_8',
  Digit9: 'last_tab',
  Digit0: 'zoom_reset',
  Numpad0: 'zoom_reset',
  Equal: 'zoom_in',
  NumpadAdd: 'zoom_in',
  Minus: 'zoom_out',
  NumpadSubtract: 'zoom_out',
  KeyP: 'print',
};

const SHIFTED: Record<string, BrowserShortcut> = {
  KeyC: 'copy_url',
  KeyT: 'reopen_tab',
  KeyR: 'hard_reload',
  KeyO: 'new_chat',
  Equal: 'zoom_in',
};

const OPTIONED: Record<string, BrowserShortcut> = {
  KeyA: 'ask_spark',
};

const MAC_FIND: Record<string, BrowserShortcut> = {
  KeyG: 'find_next',
  KeyE: 'find_selection',
};

const MAC_FIND_SHIFTED: Record<string, BrowserShortcut> = {
  KeyG: 'find_previous',
};

function functionKeyFind(chord: ShortcutChord): BrowserShortcut | null {
  if (chord.code !== 'F3' || chord.meta || chord.ctrl || chord.alt) return null;
  return chord.shift ? 'find_previous' : 'find_next';
}

function tabSwitch(chord: ShortcutChord): BrowserShortcut | null {
  if (chord.code !== 'Tab' || !chord.ctrl || chord.meta || chord.alt) return null;
  return chord.shift ? 'previous_tab' : 'next_tab';
}

export function browserShortcut(chord: ShortcutChord, mac: boolean): BrowserShortcut | null {
  if (chord.composing) return null;
  const switched = tabSwitch(chord);
  if (switched) return switched;
  const primary = mac ? chord.meta && !chord.ctrl : chord.ctrl && !chord.meta;
  if (!primary) return mac ? null : functionKeyFind(chord);
  if (chord.alt) return chord.shift ? null : (OPTIONED[chord.code] ?? null);
  const macFind = mac ? (chord.shift ? MAC_FIND_SHIFTED : MAC_FIND)[chord.code] : undefined;
  return (chord.shift ? SHIFTED[chord.code] : PLAIN[chord.code]) ?? macFind ?? null;
}

export function shortcutTabIndex(
  shortcut: BrowserShortcut,
  current: number,
  count: number,
): number | null {
  if (count === 0) return null;
  if (shortcut === 'last_tab') return count - 1;
  if (shortcut === 'next_tab') return (current + 1) % count;
  if (shortcut === 'previous_tab') return (current - 1 + count) % count;
  const number = /^tab_(\d)$/.exec(shortcut);
  if (!number) return null;
  const index = Number(number[1]) - 1;
  return index < count ? index : null;
}
