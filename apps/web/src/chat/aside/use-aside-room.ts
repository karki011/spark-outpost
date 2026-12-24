import { useLayoutEffect, type RefObject } from 'react';

export function useAsideRoom(panel: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = panel.current;
    const head = element?.offsetParent;
    const surface = head?.parentElement;
    if (!element || !head || !surface) return;
    const measure = () => {
      const room = surface.getBoundingClientRect().bottom - head.getBoundingClientRect().bottom;
      element.style.setProperty('--aside-room', `${Math.max(0, room)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(head);
    observer.observe(surface);
    return () => observer.disconnect();
  }, [panel]);
}
