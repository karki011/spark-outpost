import { describe, expect, it } from 'vitest';
import type { GitHubRequest, GitHubResponse } from './connection.ts';
import { forgetGuard, guarded, hostPace } from './guard.ts';

const NOW = 1_700_000_000_000;
const RESET = 1_700_000_600;

function answering(headers: Record<string, string>, status = 200): GitHubRequest {
  const response: GitHubResponse = { status, data: {}, header: (name) => headers[name] ?? null };
  return async () => response;
}

const budget = (remaining: number, resource = 'core') => ({
  'x-ratelimit-limit': '5000',
  'x-ratelimit-remaining': String(remaining),
  'x-ratelimit-reset': String(RESET),
  'x-ratelimit-resource': resource,
});

const key = (workspaceId: string, method: 'app' | 'token' | 'gh_cli' = 'token') => ({
  workspaceId,
  host: 'github.com',
  method,
});

describe('the GitHub guard', () => {
  it('reports a host as running low once under a fifth of the budget is left', async () => {
    await guarded(answering(budget(4000)), key('w-low'), () => NOW)('GET', '/user');
    expect(hostPace('w-low', 'github.com', NOW)).toEqual({ until: 0, low: false });
    await guarded(answering(budget(900)), key('w-low'), () => NOW)('GET', '/user');
    expect(hostPace('w-low', 'github.com', NOW).low).toBe(true);
    expect(hostPace('w-low', 'github.com', RESET * 1000 + 1).low).toBe(false);
  });

  it('preserves other sign-in budgets when a connection changes', async () => {
    for (const method of ['token', 'app', 'gh_cli'] as const) {
      const spent = guarded(answering(budget(0), 403), key('changed', method), () => NOW);
      await expect(spent('GET', '/user')).rejects.toMatchObject({
        status: 429,
        method,
        until: RESET * 1000,
      });
    }
    forgetGuard(key('changed', 'token'));
    expect(hostPace('changed', 'github.com', NOW).until).toBe(RESET * 1000);
    forgetGuard(key('changed', 'app'));
    expect(hostPace('changed', 'github.com', NOW).until).toBe(RESET * 1000);
    forgetGuard(key('changed', 'gh_cli'));
    expect(hostPace('changed', 'github.com', NOW).until).toBe(0);
  });

  it('ignores the search and GraphQL budgets', async () => {
    await guarded(answering(budget(2, 'search')), key('w-search'), () => NOW)('GET', '/search');
    expect(hostPace('w-search', 'github.com', NOW).low).toBe(false);
  });

  it('gives the real reset time of a used-up budget, per workspace and host', async () => {
    const spent = guarded(answering(budget(0), 403), key('w-spent', 'app'), () => NOW);
    await expect(spent('GET', '/user')).rejects.toMatchObject({ status: 429 });
    expect(hostPace('w-spent', 'github.com', NOW).until).toBe(RESET * 1000);
    expect(hostPace('w-spent', 'git.example.com', NOW).until).toBe(0);
    expect(hostPace('w-other', 'github.com', NOW).until).toBe(0);
    forgetGuard(key('w-spent', 'app'));
    expect(hostPace('w-spent', 'github.com', NOW).until).toBe(0);
  });
});
