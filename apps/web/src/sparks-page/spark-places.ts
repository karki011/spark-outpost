import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';

const LIST = 'list';
const PAGE = 'main.sparks';
const SCROLLER = `${PAGE} .spk-body`;

interface SparkPlace<Tab> {
  tab: Tab;
  scroll: number;
}

export function sparkCardId(sparkId: string): string {
  return `spark-card-${sparkId}`;
}

function scroller(): HTMLElement | null {
  return document.querySelector<HTMLElement>(SCROLLER);
}

const USER_MOVES = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;

function restoreWhenItFits(scroll: number): () => void {
  const page = document.querySelector<HTMLElement>(PAGE);
  if (!page) return () => {};
  const grown = new MutationObserver(() => {
    const body = scroller();
    if (!body) return;
    body.scrollTop = scroll;
    if (body.scrollTop >= scroll) stop();
  });
  const stop = () => {
    grown.disconnect();
    for (const move of USER_MOVES) page.removeEventListener(move, stop);
  };
  grown.observe(page, { childList: true, subtree: true });
  for (const move of USER_MOVES) page.addEventListener(move, stop, { passive: true });
  return stop;
}

interface Places<Tab> {
  leave(): void;
  tabOf(openId: string): Tab | null;
}

export function useSparkPlaces<Tab>(openId: string | null, tab: Tab): Places<Tab> {
  const places = useRef(new Map<string, SparkPlace<Tab>>());
  const left = useRef<string | null>(null);
  const shown = useRef({ openId, tab });

  useLayoutEffect(() => {
    shown.current = { openId, tab };
  }, [openId, tab]);

  useLayoutEffect(() => {
    const scroll = places.current.get(openId ?? LIST)?.scroll ?? 0;
    const body = scroller();
    if (body) body.scrollTop = scroll;
    const from = left.current;
    left.current = null;
    if (openId === null && from) document.getElementById(sparkCardId(from))?.focus();
    if (body && body.scrollTop < scroll) return restoreWhenItFits(scroll);
  }, [openId]);

  const leave = useCallback(() => {
    const from = shown.current;
    places.current.set(from.openId ?? LIST, { tab: from.tab, scroll: scroller()?.scrollTop ?? 0 });
    left.current = from.openId;
  }, []);
  const tabOf = useCallback((id: string) => places.current.get(id)?.tab ?? null, []);
  return useMemo(() => ({ leave, tabOf }), [leave, tabOf]);
}
