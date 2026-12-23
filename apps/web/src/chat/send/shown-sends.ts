import { createContext, use, useEffect, useState, type CSSProperties } from 'react';
import type { PendingSend } from './send-state.ts';

export const REMEMBERED_SENDS = 200;

export type ShownSends = Map<string, number>;

export const ShownSendsContext = createContext<ShownSends | null>(null);

function forgetOldest(shown: ShownSends, pending: ReadonlySet<string>): void {
  for (const id of shown.keys()) {
    if (shown.size <= REMEMBERED_SENDS) return;
    if (!pending.has(id)) shown.delete(id);
  }
}

export function useShownSends(sends: readonly PendingSend[]): void {
  const shown = use(ShownSendsContext);
  useEffect(() => {
    if (!shown) return;
    const pending = new Set(sends.map(({ message }) => message.id));
    for (const id of pending) {
      if (!shown.has(id)) shown.set(id, performance.now());
    }
    forgetOldest(shown, pending);
  }, [shown, sends]);
}

export function useContinuedEntrance(id: string): CSSProperties | undefined {
  const shown = use(ShownSendsContext);
  const [style] = useState(() => {
    const at = shown?.get(id);
    return at === undefined
      ? undefined
      : { animationDelay: `${Math.round(at - performance.now())}ms` };
  });
  return style;
}
