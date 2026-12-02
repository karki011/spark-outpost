import { describe, expect, it } from 'vitest';
import type { Db } from '../persistence/db.ts';
import type { RunStore } from '../run-store/run-store.ts';
import type { TurnDeps } from './agent-turn.ts';
import { startControl } from './run-control.ts';

const lease = { jobId: 'job-1', runId: 'run-1', token: 'token-1', attempt: 1 };
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

function fakeStore(state: { held: boolean; cancelled: boolean }) {
  const signals = new Set<() => void>();
  const store = {
    renewLease: async () => state.held,
    isCancelRequested: async () => state.cancelled,
    onSignal: (_runId: string, listener: () => void) => {
      signals.add(listener);
      return () => signals.delete(listener);
    },
  } as Partial<RunStore> as RunStore;
  return { store, signal: () => signals.forEach((listener) => listener()), signals };
}

function deps(store: RunStore): TurnDeps {
  const unusedDb = {
    query: () => Promise.reject(new Error('the database is not used')),
  } as unknown as Db;
  return {
    db: unusedDb,
    runStore: store,
    providers: new Map(),
    leaseSeconds: 3,
    cancelPollMs: 60_000,
  };
}

describe('startControl with an injected run store', () => {
  it('stops as cancelled when the store reports a stop after a run signal', async () => {
    const state = { held: true, cancelled: false };
    const fake = fakeStore(state);
    const control = startControl(deps(fake.store), lease);
    await settle();
    expect(control.reason()).toBeNull();
    state.cancelled = true;
    fake.signal();
    await settle();
    expect(control.reason()).toBe('cancelled');
    expect(control.signal.aborted).toBe(true);
    control.dispose();
    expect(fake.signals.size).toBe(0);
  });

  it('stops as lease lost when the store no longer holds the lease', async () => {
    const state = { held: false, cancelled: false };
    const control = startControl(deps(fakeStore(state).store), lease);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    expect(control.reason()).toBe('lease_lost');
    control.dispose();
  });
});
