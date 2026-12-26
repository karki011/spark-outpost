import { useLayoutEffect, useState, useSyncExternalStore, type CSSProperties } from 'react';

const PANEL = 'main.main, .main[role="main"], main.page';
const BELOW_HEADER_PX = 58;

function findPanel(): HTMLElement | null {
  const panels = document.querySelectorAll<HTMLElement>(PANEL);
  return [...panels].find((panel) => panel.getClientRects().length > 0) ?? null;
}

function measure(panel: HTMLElement | null): CSSProperties | undefined {
  if (!panel) return undefined;
  const rect = panel.getBoundingClientRect();
  if (rect.width === 0) return undefined;
  return {
    left: `${rect.left + rect.width / 2}px`,
    top: `${rect.top + BELOW_HEADER_PX}px`,
    maxWidth: `${Math.max(0, rect.width - 24)}px`,
  };
}

const listeners = new Set<() => void>();
let current: HTMLElement | null = null;
let swaps: MutationObserver | null = null;
let frame: number | null = null;

function check() {
  frame = null;
  const panel = findPanel();
  if (panel === current) return;
  current = panel;
  for (const listener of listeners) listener();
}

function checkNextFrame() {
  frame ??= requestAnimationFrame(check);
}

function stopWatching() {
  swaps?.disconnect();
  swaps = null;
  if (frame !== null) cancelAnimationFrame(frame);
  frame = null;
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    current = findPanel();
    swaps = new MutationObserver(checkNextFrame);
    swaps.observe(document.body, { childList: true, subtree: true });
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stopWatching();
  };
}

function shownPanel(): HTMLElement | null {
  return listeners.size === 0 ? findPanel() : current;
}

export function usePanelElement(): HTMLElement | null {
  return useSyncExternalStore(subscribe, shownPanel);
}

export function usePanelAnchor(): CSSProperties | undefined {
  const panel = usePanelElement();
  const [style, setStyle] = useState<CSSProperties | undefined>(() => measure(panel));
  useLayoutEffect(() => {
    const update = () => setStyle(measure(panel));
    const resize = new ResizeObserver(update);
    if (panel) resize.observe(panel);
    window.addEventListener('resize', update);
    update();
    return () => {
      resize.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [panel]);
  return style;
}
