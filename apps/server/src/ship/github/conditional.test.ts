import { describe, expect, it } from 'vitest';
import { conditional } from './conditional.ts';
import type { GitHubRequest, GitHubResponse } from './connection.ts';

interface Sent {
  method: string;
  path: string;
  ifNoneMatch: string | null;
}

function github(answers: (sent: Sent) => GitHubResponse) {
  const sent: Sent[] = [];
  const request: GitHubRequest = async (method, path, _body, headers) => {
    const call = { method, path, ifNoneMatch: headers?.['if-none-match'] ?? null };
    sent.push(call);
    return answers(call);
  };
  return { request, sent };
}

const answer = (status: number, data: unknown, etag: string | null): GitHubResponse => ({
  status,
  data,
  header: (name) => (name === 'etag' ? etag : null),
});

describe('conditional requests', () => {
  it('never retains raw pull request patches', async () => {
    const { request } = github(() => answer(200, [{ patch: 'private' }], '"v1"'));
    const cache = new Map();
    await conditional(request, cache)('GET', '/repos/a/b/pulls/7/files?per_page=100');
    expect(cache.size).toBe(0);
  });

  it('asks again with the ETag and answers from what it kept when nothing changed', async () => {
    const { request, sent } = github(({ ifNoneMatch }) =>
      ifNoneMatch === '"v1"' ? answer(304, null, null) : answer(200, { title: 'One' }, '"v1"'),
    );
    const get = conditional(request, new Map());
    expect(await get('GET', '/repos/a/b/pulls/1')).toMatchObject({ status: 200 });
    const again = await get('GET', '/repos/a/b/pulls/1');
    expect(again).toMatchObject({ status: 200, data: { title: 'One' } });
    expect(sent.map((call) => call.ifNoneMatch)).toEqual([null, '"v1"']);
  });

  it('takes the new answer and its ETag when the page changed', async () => {
    let version = 1;
    const { request, sent } = github(() => answer(200, { version }, `"v${version}"`));
    const get = conditional(request, new Map());
    await get('GET', '/x');
    version = 2;
    expect((await get('GET', '/x')).data).toEqual({ version: 2 });
    await get('GET', '/x');
    expect(sent.map((call) => call.ifNoneMatch)).toEqual([null, '"v1"', '"v2"']);
  });

  it('keeps each path apart and never touches a write', async () => {
    const { request, sent } = github(({ path }) => answer(200, path, `"${path}"`));
    const send = conditional(request, new Map());
    await send('GET', '/a');
    await send('GET', '/b');
    await send('POST', '/a', { title: 'x' });
    await send('GET', '/a');
    expect(sent.map((call) => call.ifNoneMatch)).toEqual([null, null, null, '"/a"']);
  });

  it('forgets a path that stopped answering 200 or has no ETag', async () => {
    const answers = [answer(200, 1, '"v1"'), answer(404, null, null), answer(200, 2, null)];
    const { request, sent } = github(() => answers.shift()!);
    const get = conditional(request, new Map());
    await get('GET', '/x');
    expect((await get('GET', '/x')).status).toBe(404);
    await get('GET', '/x');
    expect(sent.map((call) => call.ifNoneMatch)).toEqual([null, '"v1"', null]);
  });

  it('passes a 304 through when it has nothing kept for it', async () => {
    const { request } = github(() => answer(304, null, null));
    expect((await conditional(request, new Map())('GET', '/x')).status).toBe(304);
  });
});
