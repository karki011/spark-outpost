import { DatabaseSync } from 'node:sqlite';
import { expect, it, vi } from 'vitest';
import { WatchRoom } from './worker.ts';
it('isolates two users, revokes connected devices and blocks expired grants', async () => {
  const db = new DatabaseSync(':memory:');
  const sockets = ['a', 'b'].map((digest) => ({ digest, close: vi.fn(), send: vi.fn() }));
  const room = new WatchRoom({
    storage: {
      sql: {
        exec(query, ...params) {
          const stmt = db.prepare(query);
          if (query.startsWith('SELECT'))
            return {
              rowsWritten: 0,
              toArray: () => stmt.all(...params) as { digest: string; user_id: string }[],
            };
          return { rowsWritten: Number(stmt.run(...params).changes), toArray: () => [] };
        },
      },
    },
    acceptWebSocket: vi.fn(),
    getWebSockets: (tag) =>
      sockets.filter((s) => !tag || s.digest === tag) as unknown as WebSocket[],
    getTags: (socket) => [(socket as unknown as { digest: string }).digest],
  });
  const grant = (digest: string, user: string, method = 'POST') =>
    room.fetch(new Request('https://room/grants', { method, headers: { digest, user } }));
  const send = (delivery: string) =>
    room.fetch(
      new Request('https://room/send', { method: 'POST', body: JSON.stringify([{ delivery }]) }),
    );
  try {
    expect((await grant('a', '1')).status).toBe(204);
    expect((await grant('b', '2')).status).toBe(204);
    expect((await grant('a', '2')).status).toBe(409);
    expect((await grant('a', '2', 'DELETE')).status).toBe(404);
    await send('one');
    await send('one');
    expect((await grant('a', '1', 'DELETE')).status).toBe(204);
    expect(sockets[0]!.close).toHaveBeenCalledWith(1008, 'Revoked');
    expect(
      (await room.fetch(new Request('https://room/events', { headers: { digest: 'a' } }))).status,
    ).toBe(401);
    await send('two');
    expect(sockets[1]!.close).not.toHaveBeenCalled();
    db.exec('UPDATE devices SET expires=0');
    await send('three');
    expect(sockets[0]!.send).toHaveBeenCalledTimes(1);
    expect(sockets[1]!.send).toHaveBeenCalledTimes(2);
    expect(sockets[1]!.close).toHaveBeenCalledWith(1008, 'Expired');
  } finally {
    db.close();
  }
});
