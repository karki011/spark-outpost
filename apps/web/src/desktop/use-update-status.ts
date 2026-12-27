import { createContext, useEffect, useState } from 'react';
import type { UpdateStatus } from '@spark-outpost/contracts';
import { sparkDesktop } from './desktop-bridge.ts';

export const AboutUpdateStatus = createContext<UpdateStatus | null | undefined>(null);

export function useUpdateStatus() {
  const [status, setStatus] = useState<UpdateStatus | null>();
  useEffect(() => {
    const updates = sparkDesktop()?.updates;
    if (!updates) return;
    let live = true;
    function initial(next: UpdateStatus | null) {
      if (live) setStatus((current) => (current === undefined ? next : current));
    }
    void updates.get().then(initial, () => initial(null));
    const off = updates.onChange(setStatus);
    return () => {
      live = false;
      off();
    };
  }, []);
  return sparkDesktop()?.updates ? status : null;
}
