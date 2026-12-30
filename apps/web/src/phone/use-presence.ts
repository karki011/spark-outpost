import { useEffect } from 'react';
import { z } from 'zod';
import { usePlaceConnection } from '../places/PlaceScope.tsx';
import type { PlaceConnection } from '../places/place.ts';

const HEARTBEAT_MS = 30_000;
const CLIENT_ID = crypto.randomUUID();

const focusedNow = () => document.visibilityState === 'visible' && document.hasFocus();

const reportPresence = (connection: PlaceConnection, focused: boolean): Promise<null> =>
  connection.request(z.null(), '/presence', {
    method: 'POST',
    body: JSON.stringify({ focused, clientId: CLIENT_ID }),
  });

export function usePresence(wanted: boolean): void {
  const connection = usePlaceConnection();
  useEffect(() => {
    if (!wanted) return;
    let last: boolean | null = null;
    const report = (force: boolean) => {
      const focused = focusedNow();
      if (!force && focused === last) return;
      last = focused;
      void reportPresence(connection, focused).catch(() => undefined);
    };
    const changed = () => report(false);
    const beat = setInterval(() => {
      if (focusedNow()) report(true);
    }, HEARTBEAT_MS);
    report(true);
    window.addEventListener('focus', changed);
    window.addEventListener('blur', changed);
    document.addEventListener('visibilitychange', changed);
    return () => {
      clearInterval(beat);
      window.removeEventListener('focus', changed);
      window.removeEventListener('blur', changed);
      document.removeEventListener('visibilitychange', changed);
    };
  }, [connection, wanted]);
}
