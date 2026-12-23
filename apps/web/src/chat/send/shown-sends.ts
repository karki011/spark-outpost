import { createContext, use, useEffect, useState, type CSSProperties } from 'react';
import type { Message } from '@spark-outpost/contracts';
import type { PendingSend } from './send-state.ts';

const ENTRANCE_MS = 250;
const SETTLED_MS = 1_000;

export interface ShownSends {
  openedAt: number;
  times: Map<string, number>;
}

export const ShownSendsContext = createContext<ShownSends | null>(null);

export function newShownSends(): ShownSends {
  return { openedAt: Date.now(), times: new Map() };
}

function forgetSettled(times: ShownSends['times'], pending: ReadonlySet<string>, now: number) {
  for (const [id, at] of times) {
    if (!pending.has(id) && now - at > SETTLED_MS) times.delete(id);
  }
}

export function useShownSends(sends: readonly PendingSend[]): void {
  const shown = use(ShownSendsContext);
  useEffect(() => {
    if (!shown) return;
    const pending = new Set(sends.map(({ message }) => message.id));
    const added = [...pending].filter((id) => !shown.times.has(id));
    if (added.length === 0) return;
    const now = performance.now();
    forgetSettled(shown.times, pending, now);
    for (const id of added) shown.times.set(id, now);
  }, [shown, sends]);
}

function settledHere(shown: ShownSends, createdAt: string): boolean {
  const created = Date.parse(createdAt);
  return created >= shown.openedAt && Date.now() - created > SETTLED_MS;
}

export function useContinuedEntrance({
  id,
  createdAt,
}: Pick<Message, 'id' | 'createdAt'>): CSSProperties | undefined {
  const shown = use(ShownSendsContext);
  const [style] = useState(() => {
    const at = shown?.times.get(id);
    if (at !== undefined) return { animationDelay: `${Math.round(at - performance.now())}ms` };
    if (shown && settledHere(shown, createdAt)) return { animationDelay: `-${ENTRANCE_MS}ms` };
    return undefined;
  });
  return style;
}
