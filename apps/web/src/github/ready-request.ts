import { useEffect } from 'react';

let waiting = false;
const listeners = new Set<() => void>();

export function requestReadyList(): void {
  waiting = true;
  for (const listener of listeners) listener();
}

export function readyListRequested(): boolean {
  return waiting;
}

export function readyListShown(): void {
  waiting = false;
}

export function useReadyListRequests(open: () => void): void {
  useEffect(() => {
    listeners.add(open);
    return () => {
      listeners.delete(open);
    };
  }, [open]);
}
