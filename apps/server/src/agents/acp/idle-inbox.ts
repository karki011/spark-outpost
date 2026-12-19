import type { ProviderMessage, SteerOutcome, SteerRequests } from '../../providers/provider.ts';
import { INBOX_HOLD_CEILING_MS } from '../../providers/steer-limits.ts';

export interface IdleInbox {
  open(): void;
  close(): void;
  hold(held: boolean): void;
  deliver(text: ProviderMessage): SteerOutcome;
  offer(text: ProviderMessage): boolean;
  arrived(): Promise<void>;
  take(): ProviderMessage | null;
}

export interface HoldCeiling {
  ceilingMs?: number;
  now?: () => number;
}

export function createIdleInbox(listening?: SteerRequests, ceiling: HoldCeiling = {}): IdleInbox {
  const ceilingMs = ceiling.ceilingMs ?? INBOX_HOLD_CEILING_MS;
  const now = ceiling.now ?? Date.now;
  const waiting: ProviderMessage[] = [];
  let accepting = false;
  let holding = false;
  let refusedAt: number | null = null;
  let wake: (() => void) | null = null;
  let stopListening: () => void = () => undefined;
  const offer = (text: ProviderMessage) => {
    if (!accepting) return false;
    waiting.push(text);
    wake?.();
    wake = null;
    return true;
  };
  const deliver = (text: ProviderMessage): SteerOutcome => {
    if (!accepting || !holding) return offer(text);
    refusedAt ??= now();
    if (now() - refusedAt < ceilingMs) return 'later';
    refusedAt = null;
    return offer(text) ? 'overdue' : false;
  };
  return {
    open() {
      accepting = true;
      stopListening = listening?.attach(async (text) => deliver(text)) ?? stopListening;
    },
    close() {
      accepting = false;
      holding = false;
      refusedAt = null;
      stopListening();
      stopListening = () => undefined;
    },
    hold(held) {
      holding = held;
      if (!held) refusedAt = null;
    },
    deliver,
    offer,
    arrived() {
      if (waiting.length > 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        wake = resolve;
      });
    },
    take() {
      return waiting.shift() ?? null;
    },
  };
}

export function deliveringWhenIdle(
  steering: SteerRequests | undefined,
  inbox: IdleInbox,
): SteerRequests | undefined {
  if (!steering) return undefined;
  return {
    attach: (send) => steering.attach(async (text) => inbox.deliver(text) || send(text)),
    cannotSteer: () => steering.cannotSteer?.(),
  };
}
