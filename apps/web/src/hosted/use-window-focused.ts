import { useSyncExternalStore } from 'react';
import { focusManager } from '@tanstack/react-query';

export function useWindowFocused(): boolean {
  return useSyncExternalStore(focusManager.subscribe, () => focusManager.isFocused());
}
