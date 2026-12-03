import { useEffect, type KeyboardEvent, type RefObject } from 'react';

const PHONE = '(max-width: 520px)';
const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select, textarea, [tabindex]';

function focusables(sheet: HTMLElement): HTMLElement[] {
  return [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => element.tabIndex >= 0 && element.getClientRects().length > 0,
  );
}

export function usePhoneSheet(sheet: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!window.matchMedia(PHONE).matches) return;
    const body = document.body;
    const before = body.style.overflow;
    body.style.overflow = 'hidden';
    return () => {
      body.style.overflow = before;
    };
  }, []);

  return (event: KeyboardEvent<HTMLElement>) => {
    const root = sheet.current;
    if (event.key !== 'Tab' || !root || !window.matchMedia(PHONE).matches) return;
    const items = focusables(root);
    const first = items[0];
    const last = items.at(-1);
    if (!first || !last) return;
    const active = document.activeElement;
    const atStart = active === first || active === root || active?.id === 'sr-detail-title';
    if (event.shiftKey && atStart) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };
}
