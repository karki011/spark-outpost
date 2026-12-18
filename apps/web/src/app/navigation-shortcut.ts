import { useEffect, useRef } from 'react';
import { keysText } from '../ui/Keys.tsx';
import { MAC } from '../ui/shortcuts.ts';
import type { AppView } from './Destinations.tsx';

export const NAV_SHORTCUT_COUNT = 9;

type NavigationChord = Pick<
  KeyboardEvent,
  'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'repeat' | 'isComposing'
> & { getModifierState: (key: string) => boolean };

export function navigationShortcutNumber(event: NavigationChord, mac: boolean): number | null {
  if (event.repeat || event.isComposing || event.shiftKey || !event.altKey) return null;
  if (event.getModifierState('AltGraph')) return null;
  const modifier = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!modifier) return null;
  const digit = /^Digit([1-9])$/.exec(event.code);
  return digit ? Number(digit[1]) : null;
}

export function navigationHint(number: number): string | undefined {
  if (number > NAV_SHORTCUT_COUNT) return undefined;
  return keysText(MAC ? ['⌥', '⌘', String(number)] : ['Ctrl', 'Alt', String(number)]);
}

export function navigationAriaKeys(number: number): string | undefined {
  if (number > NAV_SHORTCUT_COUNT) return undefined;
  return MAC ? `Alt+Meta+${number}` : `Control+Alt+${number}`;
}

export function navigationTitle(label: string, number: number): string {
  const hint = navigationHint(number);
  return hint ? `${label} · ${hint}` : label;
}

export function useNavigationShortcuts(
  views: readonly AppView[],
  onView: (view: AppView) => void,
): void {
  const latest = useRef({ views, onView });
  useEffect(() => {
    latest.current = { views, onView };
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const number = navigationShortcutNumber(event, MAC);
      if (number === null) return;
      const target = latest.current.views[number - 1];
      if (!target) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      latest.current.onView(target);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
