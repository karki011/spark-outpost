import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, LOCAL_CONNECTION, connectPlace } from './place-connection.ts';
import { LOCAL_PLACE } from './place.ts';
import { STUDIO, STUDIO_TOKEN, fakeStudio, stubLocalStreams } from './places-test-support.ts';

const ok = z.object({ ok: z.boolean() });

function stubFetch(body: unknown, status = 200) {
  const fetched = vi.fn((_url: string, _init?: RequestInit) =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );
  vi.stubGlobal('fetch', fetched);
  return fetched;
}

afterEach(() => vi.unstubAllGlobals());

describe('this computer', () => {
  it('asks the page origin under /api with the request unchanged', async () => {
    const fetched = stubFetch({ ok: true });
    const body = JSON.stringify({ a: 1 });
    await LOCAL_CONNECTION.request(ok, '/health', { method: 'POST', body });
    expect(fetched.mock.calls).toEqual([
      ['/api/health', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } }],
    ]);
  });

  it('sends a plain read with only the content type', async () => {
    const fetched = stubFetch({ ok: true });
    await LOCAL_CONNECTION.request(ok, '/health');
    expect(fetched.mock.calls).toEqual([
      ['/api/health', { headers: { 'Content-Type': 'application/json' } }],
    ]);
  });

  it('reports a refusal with the same-origin address', async () => {
    stubFetch({ error: 'Nope.' }, 403);
    const failure = await LOCAL_CONNECTION.request(ok, '/health').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 403, message: 'Nope.', url: '/api/health' });
  });

  it('opens an event stream on the page origin', () => {
    const streams = stubLocalStreams();
    LOCAL_CONNECTION.openStream('/api/events');
    expect(streams.map((stream) => stream.url)).toEqual(['/api/events']);
  });
});

describe('another computer', () => {
  it('asks its own origin and adds its credential', async () => {
    const fetched = stubFetch({ ok: true });
    await fakeStudio().connection.request(ok, '/health');
    expect(fetched.mock.calls).toEqual([
      [
        'https://studio.example/api/health',
        {
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${STUDIO_TOKEN}` },
        },
      ],
    ]);
  });

  it('keeps its credential when a caller sets the same header', async () => {
    const fetched = stubFetch({ ok: true });
    await fakeStudio().connection.request(ok, '/health', { headers: { Authorization: 'mine' } });
    expect(fetched.mock.calls[0]?.[1]?.headers).toMatchObject({
      Authorization: `Bearer ${STUDIO_TOKEN}`,
    });
  });

  it('reports a failure with its own address', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    const failure = await fakeStudio()
      .connection.request(ok, '/health')
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({ status: 0, url: 'https://studio.example/api/health' });
  });

  it('opens its event stream through its access, never a same-origin EventSource', () => {
    const local = stubLocalStreams();
    const studio = fakeStudio();
    studio.connection.openStream('/api/events');
    expect(studio.streams.map((stream) => stream.url)).toEqual([
      'https://studio.example/api/events',
    ]);
    expect(local).toEqual([]);
  });

  it('refuses a place without an origin of its own', () => {
    const access = { headers: () => ({}), openStream: () => new EventSource('/') };
    expect(() => connectPlace(LOCAL_PLACE, access)).toThrow();
    expect(() => connectPlace({ ...STUDIO, origin: '' }, access)).toThrow();
    expect(() => connectPlace({ ...STUDIO, origin: '/api' }, access)).toThrow();
    expect(() => connectPlace({ ...STUDIO, origin: 'https://studio.example/x' }, access)).toThrow();
  });
});
