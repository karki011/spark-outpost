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

type WatcherWindow = Window & { CloseWatcher?: new () => CloseWatcherLike };

function entryState(): Record<string, unknown> {
  const state: unknown = window.history.state;
  return typeof state === 'object' && state !== null ? (state as Record<string, unknown>) : {};
}

const browserHistory: HistoryHost = {
  depth() {
    const depth = entryState()[STATE_KEY];
    return typeof depth === 'number' ? depth : 0;
  },
  push(depth) {
    window.history.pushState({ ...entryState(), [STATE_KEY]: depth }, '');
  },
  go(delta) {
    window.history.go(delta);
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

export function useBackLayer(open: boolean, close: () => void): void {
  const phone = useMediaQuery(PHONE_QUERY);
  const touch = useMediaQuery(TOUCH_QUERY);
  const onBack = useStableCallback(close);
  const active = open && phone && touch;
  useEffect(() => {
    if (!active) return;
    return backStack().open(onBack);
  }, [active, onBack]);
}
