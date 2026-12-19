import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';

const OPEN_DELAY_MS = 120;
const CLOSE_DELAY_MS = 280;
const KEEPS_OPEN = 'nav.side, .side-peek-edge, .side-toggle';
const CLOSES = '.main, .cpanes, .rail, .view > main, .workspace-tools';

export interface SidebarPeek {
  shown: boolean;
  openSoon: (event: PointerEvent) => void;
  cancelOpen: () => void;
  close: () => void;
}

function typingInSidebar(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLElement && active.matches('nav.side input, nav.side textarea');
}

export function useSidebarPeek(available: boolean): SidebarPeek {
  const [open, setOpen] = useState(false);
  const [wasAvailable, setWasAvailable] = useState(available);
  if (wasAvailable !== available) {
    setWasAvailable(available);
    if (!available) setOpen(false);
  }
  const opening = useRef<number | null>(null);
  const closing = useRef<number | null>(null);
  const shown = available && open;

  const cancelOpen = useCallback(() => {
    if (opening.current !== null) window.clearTimeout(opening.current);
    opening.current = null;
  }, []);
  const cancelClose = useCallback(() => {
    if (closing.current !== null) window.clearTimeout(closing.current);
    closing.current = null;
  }, []);
  const close = useCallback(() => {
    cancelOpen();
    cancelClose();
    setOpen(false);
  }, [cancelOpen, cancelClose]);
  const openSoon = useCallback(
    (event: PointerEvent) => {
      if (!available || event.pointerType !== 'mouse' || opening.current !== null) return;
      opening.current = window.setTimeout(() => {
        opening.current = null;
        setOpen(true);
      }, OPEN_DELAY_MS);
    },
    [available],
  );

  useEffect(() => {
    if (!shown) return;
    const closeSoon = () => {
      if (closing.current !== null) return;
      closing.current = window.setTimeout(() => {
        closing.current = null;
        if (typingInSidebar()) closeSoon();
        else setOpen(false);
      }, CLOSE_DELAY_MS);
    };
    const onOver = (event: globalThis.PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(KEEPS_OPEN) || !target?.closest(CLOSES)) cancelClose();
      else closeSoon();
    };
    document.addEventListener('pointerover', onOver);
    return () => {
      document.removeEventListener('pointerover', onOver);
      cancelClose();
    };
  }, [shown, cancelClose]);

  useEffect(() => {
    if (!available) cancelOpen();
    return cancelOpen;
  }, [available, cancelOpen]);

  return { shown, openSoon, cancelOpen, close };
}
