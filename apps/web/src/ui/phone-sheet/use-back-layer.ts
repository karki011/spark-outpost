import { useEffect } from 'react';
import { PHONE_QUERY, TOUCH_QUERY, useMediaQuery } from '../breakpoints.ts';
import { useStableCallback } from '../use-stable-callback.ts';
import {
  createHistoryStack,
  createWatcherStack,
  type BackStack,
  type CloseWatcherLike,
  type HistoryHost,
} from './back-stack.ts';

const STATE_KEY = 'sparkBack';

export const BACK_RANK = { chat: 0, drawer: 1, settings: 2, sheet: 3 } as const;

type WatcherWindow = Window & { CloseWatcher?: new () => CloseWatcherLike };

function entryState(): Record<string, unknown> {
  const state: unknown = window.history.state;
  return typeof state === 'object' && state !== null ? (state as Record<string, unknown>) : {};
}

const browserHistory: HistoryHost = {
  mark() {
    const mark = entryState()[STATE_KEY];
    return mark === 'guard' || mark === 'base' ? mark : null;
  },
  setBase() {
    window.history.replaceState({ ...entryState(), [STATE_KEY]: 'base' }, '');
  },
  pushGuard() {
    window.history.pushState({ ...entryState(), [STATE_KEY]: 'guard' }, '');
  },
  url() {
    return window.location.href;
  },
  setUrl(url) {
    window.history.replaceState(window.history.state, '', url);
  },
  back() {
    window.history.back();
  },
  onPop(listener) {
    window.addEventListener('popstate', listener);
  },
};

let shared: BackStack | null = null;

function backStack(): BackStack {
  if (shared) return shared;
  const Watcher = (window as WatcherWindow).CloseWatcher;
  shared = Watcher ? createWatcherStack(() => new Watcher()) : createHistoryStack(browserHistory);
  return shared;
}

export function useBackLayer(
  open: boolean,
  close: () => void,
  rank: number = BACK_RANK.sheet,
): void {
  const phone = useMediaQuery(PHONE_QUERY);
  const touch = useMediaQuery(TOUCH_QUERY);
  const onBack = useStableCallback(close);
  const active = open && phone && touch;
  useEffect(() => {
    if (!active) return;
    return backStack().open(onBack, rank);
  }, [active, onBack, rank]);
}
