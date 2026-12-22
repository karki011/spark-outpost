import { describe, expect, it } from 'vitest';
import { registryIcons } from './registry-icon.ts';

const REGISTRY = 'https://registry.example.test/v1/registry.json';
const ICON = 'https://registry.example.test/v1/kiro.svg';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>';

function iconsFrom(answer: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return answer();
  }) as typeof fetch;
  return { calls, iconOf: registryIcons(fetchImpl, REGISTRY) };
}

describe('registry icons', () => {
  it('fetches an icon once, without following redirects', async () => {
    const { calls, iconOf } = iconsFrom(() => new Response(SVG));

    const [first, second] = await Promise.all([iconOf({ icon: ICON }), iconOf({ icon: ICON })]);

    expect(first).toEqual({ type: 'image/svg+xml', data: Buffer.from(SVG).toString('base64') });
    expect(second).toEqual(first);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.init).toMatchObject({ redirect: 'error' });
  });

  it('contacts only the registry’s own address', async () => {
    const { calls, iconOf } = iconsFrom(() => new Response(SVG));

    for (const icon of [
      undefined,
      'kiro.svg',
      'https://tracker.example.test/kiro.svg',
      'http://registry.example.test/kiro.svg',
      'https://user:pass@registry.example.test/kiro.svg',
      'file:///etc/passwd',
    ]) {
      expect(await iconOf({ icon })).toBeNull();
    }
    expect(calls).toEqual([]);
  });

  it('refuses an answer that is too large, not an image or an error, and asks again', async () => {
    const answers = [
      () => new Response(`<svg>${'x'.repeat(256 * 1024)}</svg>`),
      () => new Response('<html></html>'),
      () => new Response('gone', { status: 404 }),
      () => Promise.reject(new Error('redirected')),
      () => new Response(SVG),
    ];
    const { calls, iconOf } = iconsFrom(() => answers.shift()!());

    for (let attempt = 0; attempt < 4; attempt += 1)
      expect(await iconOf({ icon: ICON })).toBeNull();
    expect(await iconOf({ icon: ICON })).not.toBeNull();
    expect(calls).toHaveLength(5);
  });
});
