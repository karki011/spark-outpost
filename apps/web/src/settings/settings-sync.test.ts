// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { announceReset } from './settings-sync.ts';

it('announces resets to other open tabs', async () => {
  const channel = new BroadcastChannel('spark-outpost.settings');
  try {
    const received = new Promise((resolve) => {
      channel.onmessage = (event) => resolve(event.data);
    });
    announceReset();
    await expect(received).resolves.toBe('reset');
  } finally {
    channel.close();
  }
});
