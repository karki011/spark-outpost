import { useEffect } from 'react';

const openers = new Set<() => void>();

export function openMemoryPage(): void {
  openers.forEach((open) => open());
}

export function useMemoryPageOpener(open: () => void): void {
  useEffect(() => {
    openers.add(open);
    return () => {
      openers.delete(open);
    };
  }, [open]);
}
