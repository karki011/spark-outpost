import { describe, expect, it } from 'vitest';
import type { LiveConnection } from './live-connection.ts';
import { createLivePool } from './live-connections.ts';

function slowToClose() {
  let finish: () => void = () => undefined;
  const closed = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const connection = {
    close: () => closed,
    gone: () => false,
    onGone: () => undefined,
    onUnbound: () => undefined,
  } as unknown as LiveConnection;
  return { connection, finish };
}

async function settledWithin(work: Promise<void>): Promise<boolean> {
  let done = false;
  void work.then(() => {
    done = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  return done;
}

describe('the live session pool', () => {
  it('frees the chat at once and reports the close as pending until the agent has gone', async () => {
    const pool = createLivePool(60_000);
    const earlier = slowToClose();
    pool.keep('chat', earlier.connection);
    expect(pool.closing('chat')).toBeNull();

    const closed = pool.close('chat');

    expect(pool.get('chat')).toBeNull();
    const pending = pool.closing('chat');
    expect(pending).not.toBeNull();
    expect(await settledWithin(pending!)).toBe(false);
    earlier.finish();
    await closed;
    await pending;
    expect(pool.closing('chat')).toBeNull();
  });

  it('makes a second close of the same chat wait for the one under way', async () => {
    const pool = createLivePool(60_000);
    const earlier = slowToClose();
    pool.keep('chat', earlier.connection);
    void pool.close('chat');

    const again = pool.close('chat');

    expect(await settledWithin(again)).toBe(false);
    earlier.finish();
    await again;
    expect(pool.closing('other')).toBeNull();
  });
});
