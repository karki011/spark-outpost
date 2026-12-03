import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HostedSparkError, hostedCall } from './client.ts';

const TARGET = { name: 'Team Spark', origin: 'https://spark.example.com' };
const TOKEN = 'a'.repeat(43);

interface Seen {
  url: string;
  init: RequestInit;
}

function fakeFetch(answer: (seen: Seen) => Promise<Response> | Response) {
  const seen: Seen[] = [];
  const fetchFn = ((url: string, init: RequestInit) => {
    seen.push({ url, init });
    return Promise.resolve(answer({ url, init }));
  }) as unknown as typeof fetch;
  return { fetchFn, seen };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function failure(promise: Promise<unknown>): Promise<HostedSparkError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(HostedSparkError);
  return error as HostedSparkError;
}

describe('calling a hosted Spark', () => {
  it('sends the token only to the saved origin, never follows a redirect and times out', async () => {
    const { fetchFn, seen } = fakeFetch(() => json(200, { ok: true }));
    await hostedCall(fetchFn, TARGET, '/api/hosted/me', z.object({ ok: z.boolean() }), {
      token: TOKEN,
    });
    expect(seen[0]!.url).toBe('https://spark.example.com/api/hosted/me');
    expect(seen[0]!.init.redirect).toBe('error');
    expect(seen[0]!.init.signal).toBeInstanceOf(AbortSignal);
    expect((seen[0]!.init.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`);
    await expect(
      hostedCall(fetchFn, TARGET, 'https://evil.test/steal', z.unknown(), { token: TOKEN }),
    ).rejects.toThrow(/left its origin/);
    await expect(
      hostedCall(fetchFn, TARGET, '//evil.test/steal', z.unknown(), { token: TOKEN }),
    ).rejects.toThrow(/left its origin/);
    expect(seen).toHaveLength(1);
  });

  it('says the Spark can’t be reached when the request fails', async () => {
    const { fetchFn } = fakeFetch(() => {
      throw new TypeError('fetch failed');
    });
    const error = await failure(hostedCall(fetchFn, TARGET, '/api/hosted/me', z.unknown()));
    expect(error.kind).toBe('unreachable');
    expect(error.message).toBe('Team Spark can’t be reached.');
  });

  it('says the Spark took too long when the request times out', async () => {
    const { fetchFn } = fakeFetch(() => {
      throw new DOMException('The operation timed out.', 'TimeoutError');
    });
    const error = await failure(hostedCall(fetchFn, TARGET, '/api/hosted/me', z.unknown()));
    expect(error.kind).toBe('timed-out');
    expect(error.message).toBe('Team Spark took too long to answer.');
  });

  it('asks to sign in again on 401', async () => {
    const { fetchFn } = fakeFetch(() => json(401, { error: 'Sign in again.' }));
    const error = await failure(hostedCall(fetchFn, TARGET, '/api/hosted/me', z.unknown()));
    expect(error.kind).toBe('signed-out');
    expect(error.message).toBe('Sign in to Team Spark again.');
  });

  it('refuses an answer that does not match the contract', async () => {
    const { fetchFn } = fakeFetch(() => json(200, { email: 42 }));
    const schema = z.object({ email: z.string() });
    const error = await failure(hostedCall(fetchFn, TARGET, '/api/hosted/me', schema));
    expect(error.kind).toBe('bad-response');
    const html = fakeFetch(() => new Response('<html>', { status: 200 }));
    expect((await failure(hostedCall(html.fetchFn, TARGET, '/x', schema))).kind).toBe(
      'bad-response',
    );
  });

  it('passes on a short plain refusal message', async () => {
    const { fetchFn } = fakeFetch(() => json(403, { error: `No.\u0007${'x'.repeat(400)}` }));
    const error = await failure(hostedCall(fetchFn, TARGET, '/x', z.unknown()));
    expect(error.kind).toBe('refused');
    expect(error.status).toBe(403);
    expect(error.message.length).toBe(300);
    expect(error.message).not.toContain('\u0007');
  });
});
