import { useEffect } from 'react';
import { flushSync } from 'react-dom';

const EDGE_SWIPE_START = 28;
const SWIPE_DISTANCE = 60;
const FOLLOW_SLOP = 10;

type TouchPoint = Pick<Touch, 'identifier' | 'clientX' | 'clientY'>;

function sideways(dx: number, dy: number): boolean {
  return Math.abs(dx) > Math.abs(dy) * 1.5;
}

export function swipeFlipsDrawer(dx: number, dy: number, open: boolean): boolean {
  if (!sideways(dx, dy)) return false;
  return open ? dx < -SWIPE_DISTANCE : dx > SWIPE_DISTANCE;
}

export function drawerShift(dx: number, open: boolean, width: number): number {
  const shift = open ? dx : dx - width;
  return Math.min(0, Math.max(-width, shift));
}

export function useEdgeSwipe(narrow: boolean, drawer: boolean, setDrawer: (open: boolean) => void) {
  useEffect(() => {
    if (!narrow) return;
    let start: TouchPoint | null = null;
    let followed: HTMLElement | null = null;
    const letGo = () => {
      followed?.style.removeProperty('transition');
      followed?.style.removeProperty('transform');
      followed = null;
    };
    const reset = () => {
      start = null;
      letGo();
    };
    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      start =
        touch && event.touches.length === 1 && (drawer || touch.clientX < EDGE_SWIPE_START)
          ? { identifier: touch.identifier, clientX: touch.clientX, clientY: touch.clientY }
          : null;
    };
    const onMove = (event: TouchEvent) => {
      const first = start;
      const now = [...event.touches].find((touch) => touch.identifier === first?.identifier);
      if (!first || !now) return;
      const dx = now.clientX - first.clientX;
      if (!followed) {
        if (Math.abs(dx) < FOLLOW_SLOP || !sideways(dx, now.clientY - first.clientY)) return;
        followed = document.querySelector<HTMLElement>('nav.side');
      }
      if (!followed) return;
      followed.style.transition = 'none';
      followed.style.transform = `translateX(${drawerShift(dx, drawer, window.innerWidth)}px)`;
    };
    const onEnd = (event: TouchEvent) => {
      const first = start;
      start = null;
      const last = event.changedTouches[0];
      if (first && last && first.identifier === last.identifier) {
        const dx = last.clientX - first.clientX;
        if (swipeFlipsDrawer(dx, last.clientY - first.clientY, drawer)) {
          flushSync(() => setDrawer(!drawer));
        }
      }
      letGo();
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchcancel', reset);
    window.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchcancel', reset);
      window.removeEventListener('touchend', onEnd);
      letGo();
    };
  }, [narrow, drawer, setDrawer]);
}
