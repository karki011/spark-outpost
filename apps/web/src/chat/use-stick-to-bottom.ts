import { useCallback, useRef, useState } from 'react';

export const FOLLOW_THRESHOLD_PX = 80;

export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export function distanceFromBottom(metrics: ScrollMetrics): number {
  return metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight;
}

export function nextFollowing(
  following: boolean,
  metrics: ScrollMetrics,
  previousTop: number,
): boolean {
  if (distanceFromBottom(metrics) <= FOLLOW_THRESHOLD_PX) return true;
  if (metrics.scrollTop < previousTop) return false;
  return following;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useStickToBottom() {
  const element = useRef<HTMLDivElement | null>(null);
  const following = useRef(true);
  const gliding = useRef(false);
  const holding = useRef(false);
  const lastTop = useRef(0);
  const [away, setAway] = useState(false);

  const toBottom = useCallback((smooth: boolean) => {
    const scroller = element.current;
    if (!scroller) return;
    if (smooth) {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
      return;
    }
    scroller.scrollTop = scroller.scrollHeight;
    lastTop.current = scroller.scrollTop;
  }, []);

  const scrollerRef = useCallback(
    (scroller: HTMLDivElement | null) => {
      element.current = scroller;
      if (!scroller) return;
      const pressed = new Set<number>();
      let held = false;
      let settling: number | undefined;
      const onResize = () => {
        if (!following.current) return;
        if (pressed.size > 0) held = true;
        else toBottom(gliding.current);
      };
      const onPress = (event: PointerEvent) => {
        pressed.add(event.pointerId);
      };
      const settle = () => {
        if (pressed.size > 0) return;
        if (held && following.current) toBottom(gliding.current);
        held = false;
      };
      const onRelease = (event: PointerEvent) => {
        if (!pressed.delete(event.pointerId) || pressed.size > 0) return;
        window.clearTimeout(settling);
        settling = window.setTimeout(settle, 0);
      };
      const onScroll = () => {
        const next = nextFollowing(following.current, scroller, lastTop.current);
        following.current = next && (following.current || !holding.current);
        lastTop.current = scroller.scrollTop;
        if (!following.current || distanceFromBottom(scroller) < 1) gliding.current = false;
        setAway(!following.current);
      };
      const observer = new ResizeObserver(onResize);
      observer.observe(scroller);
      for (const child of scroller.children) observer.observe(child);
      scroller.addEventListener('scroll', onScroll, { passive: true });
      scroller.addEventListener('pointerdown', onPress);
      window.addEventListener('pointerup', onRelease);
      window.addEventListener('pointercancel', onRelease);
      if (following.current) toBottom(false);
      return () => {
        window.clearTimeout(settling);
        observer.disconnect();
        scroller.removeEventListener('scroll', onScroll);
        scroller.removeEventListener('pointerdown', onPress);
        window.removeEventListener('pointerup', onRelease);
        window.removeEventListener('pointercancel', onRelease);
      };
    },
    [toBottom],
  );

  const follow = useCallback(() => {
    holding.current = false;
    following.current = true;
    setAway(false);
    toBottom(false);
  }, [toBottom]);

  const unfollow = useCallback(() => {
    const scroller = element.current;
    if (!scroller) return;
    following.current = distanceFromBottom(scroller) <= FOLLOW_THRESHOLD_PX;
    setAway(!following.current);
  }, []);

  const release = useCallback(() => {
    following.current = false;
    gliding.current = false;
    setAway(true);
  }, []);

  const hold = useCallback(
    (held: boolean) => {
      const ended = holding.current && !held;
      holding.current = held;
      if (ended) unfollow();
    },
    [unfollow],
  );

  const jumpToLatest = useCallback(() => {
    holding.current = false;
    following.current = true;
    gliding.current = !prefersReducedMotion();
    setAway(false);
    toBottom(gliding.current);
  }, [toBottom]);

  return { scrollerRef, scroller: element, away, follow, unfollow, release, hold, jumpToLatest };
}
