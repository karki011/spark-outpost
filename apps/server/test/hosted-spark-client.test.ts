import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HostedSparkError, hostedCall } from '../src/hosted-sparks/client.ts';

let server: Server | null = null;
const open: ServerResponse[] = [];

afterEach(async () => {
  for (const response of open.splice(0)) response.destroy();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function serve(answer: (response: ServerResponse) => void): Promise<string> {
  server = createServer((_request, response) => {
    open.push(response);
    answer(response);
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function failure(origin: string): Promise<HostedSparkError> {
  const error = await hostedCall(fetch, { name: 'Team Spark', origin }, '/api/x', z.object({}), {
    timeoutMs: 200,
  }).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(HostedSparkError);
  return error as HostedSparkError;
}

describe('a hosted Spark answer', () => {
  it('that stalls after its headers is a timeout, not an unreadable answer', async () => {
    const origin = await serve((response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.write('{');
    });
    expect((await failure(origin)).kind).toBe('timed-out');
  });

  it('that breaks off after its headers is unreachable', async () => {
    const origin = await serve((response) => {
      response.writeHead(200, { 'content-type': 'application/json', 'content-length': '100' });
      response.write('{');
      setTimeout(() => response.destroy(), 20);
    });
    expect((await failure(origin)).kind).toBe('unreachable');
  });

  it('that is not JSON is still an unreadable answer', async () => {
    const origin = await serve((response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('not json');
    });
    expect((await failure(origin)).kind).toBe('bad-response');
  });

  it('with no body reads as null, as a sign-out answers', async () => {
    const origin = await serve((response) => {
      response.writeHead(204);
      response.end();
    });
    const answer = await hostedCall(fetch, { name: 'Team Spark', origin }, '/api/x', z.null());
    expect(answer).toBeNull();
  });

  it('that is not JSON never reads as null', async () => {
    const origin = await serve((response) => {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<html>signed in elsewhere</html>');
    });
    const error = await hostedCall(fetch, { name: 'Team Spark', origin }, '/api/x', z.null()).catch(
      (caught: unknown) => caught,
    );
    expect((error as HostedSparkError).kind).toBe('bad-response');
  });
});
