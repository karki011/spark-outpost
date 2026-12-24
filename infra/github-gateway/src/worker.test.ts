import { expect, it, vi } from 'vitest';
import worker from './worker.ts';

function gateway() {
  const fetch = vi.fn(async (_request: Request) => new Response(null, { status: 204 }));
  const getByName = vi.fn((_name: string) => ({ fetch }));
  const env = {
    WEBHOOK_SECRET: 's'.repeat(48),
    ADMIN_TOKEN: 't'.repeat(48),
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
it('checks bearer format and forwards only the digest to the room', async () => {
  const { env, fetch } = gateway();
  expect((await worker.fetch(request('incorrect'), env)).status).toBe(401);
  expect((await worker.fetch(request('abc'), { ...env, ADMIN_TOKEN: 'abc' })).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
  expect((await worker.fetch(request('a'.repeat(64)), env)).status).toBe(204);
  expect(fetch.mock.calls[0]![0].headers.has('Authorization')).toBe(false);
});
it('routes the queue only to the configured room and isolates a rotated token', async () => {
  const { env, fetch, getByName } = gateway();
  const hint = { repoId: '123', numbers: [8], delivery: 'a'.repeat(64) };
  await worker.fetch(request('a'.repeat(64)), env);
  await worker.queue({ messages: [{ body: hint }, { body: { ...hint, repoId: '124' } }] }, env);
  expect(await fetch.mock.calls[1]![0].json()).toEqual([hint]);
  expect(getByName.mock.calls[0]).toEqual(getByName.mock.calls[1]);
  await worker.queue({ messages: [{ body: hint }] }, { ...env, ADMIN_TOKEN: 'u'.repeat(48) });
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

it('requires operator authentication and the configured repository and installation', async () => {
  const { env, fetch } = gateway();
  const grant = (token: string, repo = '123', installation = 'repo-hook') =>
    worker.fetch(
      new Request('https://example.org/v1/grants', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'X-Device-Digest': 'b'.repeat(64),
          'X-Github-User': '72',
          'X-Repo-Id': repo,
          'X-Installation-Id': installation,
        },
      }),
      env,
    );
  expect((await grant('a'.repeat(64))).status).toBe(401);
  expect((await grant(env.ADMIN_TOKEN, '124')).status).toBe(400);
  expect((await grant(env.ADMIN_TOKEN, '123', '42')).status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
  expect((await grant(env.ADMIN_TOKEN)).status).toBe(204);
  expect(fetch.mock.calls[0]![0].headers.has('Authorization')).toBe(false);
});
