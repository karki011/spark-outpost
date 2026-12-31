import type {
  ProviderMessage,
  SteerOutcome,
  SteerReceipt,
  SteerRequests,
  TakenMessage,
} from '../../providers/provider.ts';
import { INBOX_HOLD_CEILING_MS } from '../../providers/steer-limits.ts';

export interface IdleInbox {
  open(): void;
  close(): void;
  hold(held: boolean): void;
  deliver(text: ProviderMessage, receipt?: SteerReceipt): SteerOutcome;
  offer(text: ProviderMessage, receipt?: SteerReceipt, late?: boolean): boolean;
  arrived(): Promise<void>;
  take(): TakenMessage | null;
}

export interface HoldRules {
  readsWhileWorking?: () => boolean;
  asksOpen?: () => boolean;
  ceilingMs?: number;
  now?: () => number;
}

export function createIdleInbox(listening?: SteerRequests, rules: HoldRules = {}): IdleInbox {
  const ceilingMs = rules.ceilingMs ?? INBOX_HOLD_CEILING_MS;
  const now = rules.now ?? Date.now;
  const waiting: TakenMessage[] = [];
  let accepting = false;
  let holding = false;
  let refusedAt: number | null = null;
  let wake: (() => void) | null = null;
  let stopListening: () => void = () => undefined;
  const offer = (text: ProviderMessage, receipt?: SteerReceipt, late = false) => {
    if (!accepting) return false;
    receipt?.stored(late);
    waiting.push(receipt ? { message: text, receipt } : { message: text });
    wake?.();
    wake = null;
    return true;
  };
  const deliver = (text: ProviderMessage, receipt?: SteerReceipt): SteerOutcome => {
    if (receipt?.fromChat && rules.asksOpen?.() === true) return 'later';
    if (!accepting) return false;
    if (!holding) return offer(text, receipt);
    if (rules.readsWhileWorking?.()) {
      refusedAt = null;
      return offer(text, receipt);
    }
    if (receipt?.fromChat) return 'later';
    refusedAt ??= now();
    if (now() - refusedAt < ceilingMs) return 'later';
    refusedAt = null;
    return offer(text, receipt, true) ? 'overdue' : false;
  };
  return {
    open() {
      accepting = true;
      stopListening =
        listening?.attach(async (text, receipt) => deliver(text, receipt)) ?? stopListening;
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
    attach: (send) =>
      steering.attach(async (text, receipt) => {
        const taken = inbox.deliver(text, receipt);
        return taken ? taken : send(text, receipt);
      }),
    cannotSteer: () => steering.cannotSteer?.(),
  };
}

export function holdingWhileAsked(
  steering: SteerRequests | undefined,
  asksOpen: (() => boolean) | undefined,
): SteerRequests | undefined {
  if (!steering || !asksOpen) return steering;
  return {
    attach: (send) =>
      steering.attach(async (text, receipt) =>
        receipt?.fromChat && asksOpen() ? 'later' : send(text, receipt),
      ),
    cannotSteer: () => steering.cannotSteer?.(),
  };
}
