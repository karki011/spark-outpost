import { createContext, use, useEffect, useState, type CSSProperties } from 'react';
import type { Message } from '@spark-outpost/contracts';
import type { PendingSend } from './send-state.ts';

export const REMEMBERED_SENDS = 200;

export type ShownSends = Map<string, number>;

export const ShownSendsContext = createContext<ShownSends | null>(null);

function forgetDiscarded(shown: ShownSends, kept: ReadonlySet<string>): void {
  for (const id of shown.keys()) {
    if (!kept.has(id)) shown.delete(id);
  }
}

export function useShownSends(
  sends: readonly PendingSend[],
  messages: readonly Pick<Message, 'id'>[],
): void {
  const shown = use(ShownSendsContext);
  useEffect(() => {
    if (!shown) return;
    const pending = sends.map(({ message }) => message.id);
    const added = pending.filter((id) => !shown.has(id));
    if (added.length === 0) return;
    for (const id of added) shown.set(id, performance.now());
    if (shown.size <= REMEMBERED_SENDS) return;
    forgetDiscarded(shown, new Set([...pending, ...messages.map(({ id }) => id)]));
  }, [shown, sends, messages]);
}

export function useContinuedEntrance(id: string): CSSProperties | undefined {
  const shown = use(ShownSendsContext);
  const [style] = useState(() => {
    const at = shown?.get(id);
    return at === undefined
      ? undefined
      : { animationDelay: `${Math.round(at - performance.now())}ms` };
  });
  useEffect(() => {
    if (shown && !shown.has(id)) shown.set(id, performance.now());
  }, [shown, id]);
  return style;
}
