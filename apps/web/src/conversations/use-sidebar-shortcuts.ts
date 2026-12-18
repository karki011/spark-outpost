import { useEffect } from 'react';
import { hasModifier } from '../ui/shortcuts.ts';
import { isNewChatShortcut } from './SidebarHeader.tsx';
export function useSidebarShortcuts(startNew: () => void, search: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        document.querySelector('[aria-modal="true"]')
      )
        return;
      if (isNewChatShortcut(event)) {
        event.preventDefault();
        startNew();
      } else if (
        hasModifier(event) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        search();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startNew, search]);
}
