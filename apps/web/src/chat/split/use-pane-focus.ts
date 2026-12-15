import { useState, useEffect, type RefObject } from 'react';

export function usePaneFocus(
  pane: RefObject<HTMLElement | null>,
): [boolean, (focused: boolean) => void] {
  const [focused, setFocused] = useState(true);
  useEffect(() => {
    const moved = (event: Event) => {
      if (pane.current) setFocused(pane.current.contains(event.target as Node));
    };
    document.addEventListener('pointerdown', moved, true);
    document.addEventListener('focusin', moved, true);
    return () => {
      document.removeEventListener('pointerdown', moved, true);
      document.removeEventListener('focusin', moved, true);
    };
  }, [pane]);
  return [focused, setFocused];
}
