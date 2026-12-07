import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowedAvatarUrl, avatarImage, forgetAvatars } from './avatars.ts';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const URL_OK = 'https://avatars.githubusercontent.com/u/9?v=4';

function answer(body: Buffer, headers: Record<string, string>, status = 200) {
  return vi.fn<typeof globalThis.fetch>(
    async () => new Response(new Uint8Array(body), { status, headers }),
  );
}

afterEach(() => forgetAvatars());

describe('allowedAvatarUrl', () => {
  it("allows GitHub's avatar host and the connection's own host", () => {
    expect(allowedAvatarUrl(URL_OK, 'github.com')).not.toBeNull();
    expect(allowedAvatarUrl('https://ghe.acme.dev/avatars/u/3', 'ghe.acme.dev')).not.toBeNull();
    expect(allowedAvatarUrl('https://avatars.ghe.acme.dev/u/3', 'ghe.acme.dev')).not.toBeNull();
  });

  it('refuses other hosts, plain http, a login, a port and a bad address', () => {
    expect(allowedAvatarUrl('https://evil.test/a.png', 'github.com')).toBeNull();
    expect(allowedAvatarUrl('http://avatars.githubusercontent.com/u/9', 'github.com')).toBeNull();
    expect(
      allowedAvatarUrl('https://me:pw@avatars.githubusercontent.com/u/9', 'github.com'),
    ).toBeNull();
    expect(
      allowedAvatarUrl('https://avatars.githubusercontent.com:8443/u/9', 'github.com'),
    ).toBeNull();
    expect(allowedAvatarUrl('https://127.0.0.1/u/9', 'github.com')).toBeNull();
    expect(allowedAvatarUrl('not a url', 'github.com')).toBeNull();
  });
});

describe('avatarImage', () => {
  it('downloads an image once and serves it from the cache after', async () => {
    const fetch = answer(PNG, { 'content-type': 'image/png' });
    const first = await avatarImage({ fetch }, URL_OK, 'github.com');
    const second = await avatarImage({ fetch }, URL_OK, 'github.com');
    expect(first).toEqual({ type: 'image/png', body: PNG });
    expect(second).toEqual(first);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![1]).toMatchObject({ redirect: 'error' });
  });

  it('never asks a host it does not allow', async () => {
    const fetch = answer(PNG, { 'content-type': 'image/png' });
    expect(await avatarImage({ fetch }, 'https://evil.test/a.png', 'github.com')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses an answer that is not an image, too large, or not a 200', async () => {
    const html = answer(Buffer.from('<p>hi</p>'), { 'content-type': 'text/html' });
    expect(await avatarImage({ fetch: html }, URL_OK, 'github.com')).toBeNull();
    forgetAvatars();
    const large = answer(Buffer.alloc(300 * 1024), { 'content-type': 'image/png' });
    expect(await avatarImage({ fetch: large }, URL_OK, 'github.com')).toBeNull();
    forgetAvatars();
    const missing = answer(PNG, { 'content-type': 'image/png' }, 404);
    expect(await avatarImage({ fetch: missing }, URL_OK, 'github.com')).toBeNull();
  });

  it('stops reading an image sent without a length once it passes the limit', async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 64 * 1024;
        controller.enqueue(new Uint8Array(64 * 1024));
        if (pulled >= 8 * 1024 * 1024) controller.close();
      },
    });
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response(stream, { headers: { 'content-type': 'image/png' } }),
    );
    expect(await avatarImage({ fetch }, URL_OK, 'github.com')).toBeNull();
    expect(pulled).toBeLessThan(1024 * 1024);
  });

  it('tries again ten minutes after a failure', async () => {
    let now = 0;
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new Error('offline');
    });
    const deps = { fetch, now: () => now };
    expect(await avatarImage(deps, URL_OK, 'github.com')).toBeNull();
    now += 5 * 60_000;
    expect(await avatarImage(deps, URL_OK, 'github.com')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    now += 6 * 60_000;
    await avatarImage(deps, URL_OK, 'github.com');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
