import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';

const LIST = 'list';
const SCROLLER = 'main.sparks .spk-body';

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
    if (body && scroll > 0) body.scrollTop = scroll;
    const from = left.current;
    left.current = null;
    if (openId === null && from) document.getElementById(sparkCardId(from))?.focus();
  }, [openId]);

  const leave = useCallback(() => {
    const from = shown.current;
    places.current.set(from.openId ?? LIST, { tab: from.tab, scroll: scroller()?.scrollTop ?? 0 });
    left.current = from.openId;
  }, []);
  const tabOf = useCallback((id: string) => places.current.get(id)?.tab ?? null, []);
  return useMemo(() => ({ leave, tabOf }), [leave, tabOf]);
}
