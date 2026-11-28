import { useEffect, useSyncExternalStore } from 'react';
import type { RemoteTab } from './remote-tabs.ts';

let shown = false;
let wanted: RemoteTab | null = null;
const shownListeners = new Set<() => void>();
const requestListeners = new Set<(tab: RemoteTab) => void>();

function setShown(next: boolean): void {
  if (shown === next) return;
  shown = next;
  for (const listener of shownListeners) listener();
}

function subscribeShown(listener: () => void): () => void {
  shownListeners.add(listener);
  return () => {
    shownListeners.delete(listener);
  };
}

export function useReportDevicesTab(onScreen: boolean): void {
  useEffect(() => {
    setShown(onScreen);
    return () => setShown(false);
  }, [onScreen]);
}

export function useDevicesTabShown(): boolean {
  return useSyncExternalStore(subscribeShown, () => shown);
}

export function requestRemoteTab(tab: RemoteTab): void {
  wanted = tab;
  for (const listener of requestListeners) listener(tab);
}

export function useRemoteTabRequest(open: (tab: RemoteTab) => void): void {
  useEffect(() => {
    const take = (tab: RemoteTab) => {
      wanted = null;
      open(tab);
    };
    if (wanted) take(wanted);
    requestListeners.add(take);
    return () => {
      requestListeners.delete(take);
    };
  }, [open]);
}
