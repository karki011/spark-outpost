import { describe, expect, it } from 'vitest';
import { apiBaseFor } from '../remote.ts';
import { ghCliRequest, endpointFor, parseGhAnswer } from './transports.ts';

describe('endpointFor', () => {
  it('keeps REST and GraphQL under the API base on github.com', () => {
    const base = apiBaseFor('github.com');
    expect(endpointFor(base, '/user')).toBe('https://api.github.com/user');
    expect(endpointFor(base, '/graphql')).toBe('https://api.github.com/graphql');
  });

  it('sends GraphQL to /api/graphql on GitHub Enterprise Server', () => {
    const base = apiBaseFor('git.example.com');
    expect(endpointFor(base, '/user')).toBe('https://git.example.com/api/v3/user');
    expect(endpointFor(base, '/graphql')).toBe('https://git.example.com/api/graphql');
  });
});

describe('ghCliRequest', () => {
  const answering = (stderr: string) =>
    ghCliRequest('/usr/bin/gh', 'github.com', () =>
      Promise.resolve({ code: 1, stdout: '', stderr }),
    );

  it('reads the HTTP status from either way gh prints it', async () => {
    await expect(answering('gh: HTTP 502')('POST', '/graphql')).resolves.toMatchObject({
      status: 502,
    });
    await expect(answering('gh: Not Found (HTTP 404)')('GET', '/repos/a/b')).resolves.toMatchObject(
      { status: 404 },
    );
  });

  it('sends an array of objects as gh nested fields, strings never read as files', async () => {
    const seen: string[][] = [];
    const request = ghCliRequest('/usr/bin/gh', 'github.com', (_path, args) => {
      seen.push(args);
      return Promise.resolve({ code: 0, stdout: '{}', stderr: '' });
    });
    await request('PUT', '/repos/a/b/pulls/1/reviews', {
      body: '@etc/passwd',
      comments: [{ path: 'a.ts', line: 3, body: 'Hi' }],
    });
    expect(seen[0]).toEqual(
      expect.arrayContaining([
        '-X',
        'PUT',
        '-f',
        'body=@etc/passwd',
        '-f',
        'comments[][path]=a.ts',
      ]),
    );
    expect(seen[0]!.join(' ')).toContain('-F comments[][line]=3 -f comments[][body]=Hi');
  });

  it('points to the login only when gh gave no HTTP status', async () => {
    await expect(answering('error connecting to api.github.com')('GET', '/user')).rejects.toThrow(
      /gh auth status/,
    );
  });
});

describe('gh answers with headers', () => {
  const OK = [
    'HTTP/2.0 200 OK',
    'Etag: "abc"',
    'X-Ratelimit-Remaining: 4349',
    '',
    '{"number":1}',
  ].join('\r\n');

  it('reads the status, the headers by any case, and the body', () => {
    const answer = parseGhAnswer(OK);
    expect(answer).toMatchObject({ status: 200, data: { number: 1 } });
    expect(answer?.header('etag')).toBe('"abc"');
    expect(answer?.header('x-ratelimit-remaining')).toBe('4349');
    expect(answer?.header('retry-after')).toBeNull();
  });

  it('reads a not-modified answer, which has no body', () => {
    expect(parseGhAnswer('HTTP/2.0 304 Not Modified\r\nEtag: "abc"\r\n\r\n')).toMatchObject({
      status: 304,
      data: null,
    });
  });

  it('leaves output with no status line to the older reading', () => {
    expect(parseGhAnswer('{"number":1}')).toBeNull();
    expect(parseGhAnswer('')).toBeNull();
  });

  it('asks gh for headers and sends its own, and takes the status from the answer', async () => {
    const seen: string[][] = [];
    const request = ghCliRequest('/usr/bin/gh', 'github.com', (_path, args) => {
      seen.push(args);
      return Promise.resolve({
        code: 1,
        stdout: 'HTTP/2.0 304 Not Modified\n\n',
        stderr: 'gh: HTTP 304',
      });
    });
    const answer = await request('GET', '/repos/a/b', undefined, { 'if-none-match': '"abc"' });
    expect(answer.status).toBe(304);
    expect(seen[0]).toEqual([
      'api',
      '-i',
      '--hostname',
      'github.com',
      '-X',
      'GET',
      'repos/a/b',
      '-H',
      'if-none-match: "abc"',
    ]);
  });
});
