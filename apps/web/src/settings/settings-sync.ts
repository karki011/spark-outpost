import { useEffect } from 'react';

const CHANNEL = 'spark-outpost.settings';

export function announceReset(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage('reset');
  channel.close();
}

export function useFollowReset(): void {
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data === 'reset') window.location.reload();
    };
    return () => channel.close();
  }, []);
}
