import { useSyncExternalStore } from 'react';
import type { BusyEnterAction } from '@spark-outpost/contracts';
import type { StatusStore } from '../status/status-store.ts';
import { enterWhileBusy } from './send-choice.ts';

export function useBusyEnter(
  store: StatusStore,
  preferred: BusyEnterAction | undefined,
  waitingOn: number,
): BusyEnterAction {
  const signInOpen = useSyncExternalStore(store.subscribe, () =>
    store.snapshot().pending.some(({ summary }) => summary.signIn),
  );
  return enterWhileBusy(preferred, waitingOn, signInOpen);
}
