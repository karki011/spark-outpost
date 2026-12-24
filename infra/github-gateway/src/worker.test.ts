import { expect, it, vi } from 'vitest';
import worker from './worker.ts';

function gateway() {
  const fetch = vi.fn(async (_request: Request) => new Response(null, { status: 204 }));
  const getByName = vi.fn((_name: string) => ({ fetch }));
  const env = {
    WEBHOOK_SECRET: 's'.repeat(48),
    DEVICE_TOKEN: 't'.repeat(48),
    REPO_ID: '123',
    INSTALLATION_ID: 'repo-hook',
    HINTS: { send: vi.fn() },
    ROOMS: { getByName },
  };
  return { env, fetch, getByName };
}
function request(token: string) {
  return new Request('https://example.org/v1/events', {
    headers: { Upgrade: 'websocket', Authorization: 'Bearer ' + token },
  });
}
it('only lets the authenticated client reach the room and drops the authorization header', async () => {
  const { env, fetch } = gateway();
  expect((await worker.fetch(request('incorrect'), env)).status).toBe(401);
  expect((await worker.fetch(request('abc'), { ...env, DEVICE_TOKEN: 'abc' })).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
  expect((await worker.fetch(request(env.DEVICE_TOKEN), env)).status).toBe(204);
  expect(fetch.mock.calls[0]![0].headers.has('Authorization')).toBe(false);
});
it('routes the queue only to the configured room and isolates a rotated token', async () => {
  const { env, fetch, getByName } = gateway();
  const hint = { repoId: '123', numbers: [8], delivery: 'a'.repeat(64) };
  await worker.fetch(request(env.DEVICE_TOKEN), env);
  await worker.queue({ messages: [{ body: hint }, { body: { ...hint, repoId: '124' } }] }, env);
  expect(await fetch.mock.calls[1]![0].json()).toEqual([hint]);
  expect(getByName.mock.calls[0]).toEqual(getByName.mock.calls[1]);
  await worker.queue({ messages: [{ body: hint }] }, { ...env, DEVICE_TOKEN: 'u'.repeat(48) });
  expect(getByName.mock.calls[0]).not.toEqual(getByName.mock.calls[2]);
});
it('retries a failed queue handoff', async () => {
  const { env, fetch } = gateway();
  fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(
    worker.queue(
      { messages: [{ body: { repoId: '123', numbers: [8], delivery: 'a'.repeat(64) } }] },
      env,
    ),
  ).rejects.toThrow('relay');
});
