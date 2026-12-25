import { useEffect, useSyncExternalStore } from 'react';

const openers = new Set<() => void>();
const placeListeners = new Set<() => void>();
let shownCamp: string | null = null;

export function showCampBriefing(campId: string | null): void {
  shownCamp = campId;
  placeListeners.forEach((listener) => listener());
}

function openAt(campId: string | null): void {
  showCampBriefing(campId);
  openers.forEach((open) => open());
}

export function openMemoryPage(): void {
  openAt(null);
}

export function openCampBriefing(campId: string): void {
  openAt(campId);
}

function subscribe(listener: () => void): () => void {
  placeListeners.add(listener);
  return () => placeListeners.delete(listener);
}

export function useShownCamp(): string | null {
  return useSyncExternalStore(subscribe, () => shownCamp);
}

export function useMemoryPageOpener(open: () => void): void {
  useEffect(() => {
    openers.add(open);
    return () => {
      openers.delete(open);
    };
  }, [open]);
}
