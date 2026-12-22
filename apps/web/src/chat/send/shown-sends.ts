import { createContext, use, useEffect, useState, type CSSProperties } from 'react';
import type { PendingSend } from './send-state.ts';

export type ShownSends = Map<string, number>;

export const ShownSendsContext = createContext<ShownSends | null>(null);

export function useShownSends(sends: readonly PendingSend[]): void {
  const shown = use(ShownSendsContext);
  useEffect(() => {
    if (!shown) return;
    for (const { message } of sends) {
      if (!shown.has(message.id)) shown.set(message.id, performance.now());
    }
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
