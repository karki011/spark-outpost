import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';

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

const SETTLED_MS = 150;

function restoreWhenItFits(scroll: number, loading: () => boolean): () => void {
  const page = document.querySelector<HTMLElement>(PAGE);
  if (!page) return () => {};
  let placed = scroller()?.scrollTop ?? 0;
  let settled: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(settled);
    grown.disconnect();
    for (const move of USER_MOVES) page.removeEventListener(move, stop);
  };
  const stopOnceSettled = () => {
    clearTimeout(settled);
    settled = setTimeout(() => (loading() ? stopOnceSettled() : stop()), SETTLED_MS);
  };
  const grown = new MutationObserver(() => {
    const body = scroller();
    if (!body) return;
    if (body.scrollTop !== placed) return stop();
    body.scrollTop = scroll;
    placed = body.scrollTop;
    if (placed >= scroll) return stop();
    stopOnceSettled();
  });
  grown.observe(page, { childList: true, subtree: true });
  for (const move of USER_MOVES) page.addEventListener(move, stop, { passive: true });
  stopOnceSettled();
  return stop;
}

interface Places<Tab> {
  leave(): void;
  tabOf(openId: string): Tab | null;
}

export function useSparkPlaces<Tab>(openId: string | null, tab: Tab): Places<Tab> {
  const client = useQueryClient();
  const places = useRef(new Map<string, SparkPlace<Tab>>());
  const left = useRef<string | null>(null);
  const shown = useRef({ openId, tab });
  const stopRestoring = useRef(() => {});

  useLayoutEffect(() => {
    shown.current = { openId, tab };
  }, [openId, tab]);

  useLayoutEffect(() => () => stopRestoring.current(), [tab]);

  useLayoutEffect(() => {
    const scroll = places.current.get(openId ?? LIST)?.scroll ?? 0;
    const body = scroller();
    if (body) body.scrollTop = scroll;
    const from = left.current;
    left.current = null;
    if (openId === null && from) document.getElementById(sparkCardId(from))?.focus();
    if (body && body.scrollTop < scroll) {
      stopRestoring.current = restoreWhenItFits(
        scroll,
        () => client.isFetching({ predicate: (query) => query.state.status === 'pending' }) > 0,
      );
      return () => stopRestoring.current();
    }
  }, [openId, client]);

  const leave = useCallback(() => {
    const from = shown.current;
    places.current.set(from.openId ?? LIST, { tab: from.tab, scroll: scroller()?.scrollTop ?? 0 });
    left.current = from.openId;
  }, []);
  const tabOf = useCallback((id: string) => places.current.get(id)?.tab ?? null, []);
  return useMemo(() => ({ leave, tabOf }), [leave, tabOf]);
}
