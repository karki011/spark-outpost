import type { GitHubMethod } from '@spark-outpost/contracts';
import { GitHubApiError, type GitHubRequest, type GitHubResponse } from './connection.ts';

const MAX_PAUSE_MS = 60 * 60_000;
const LOW_SHARE = 0.2;

export interface Budget {
  remaining: number;
  limit: number;
  resetAt: number;
}

export interface RateLimit {
  until: number;
  budget?: Budget | null;
}

function pauseUntil(response: GitHubResponse, now: number): number | null {
  if (response.status !== 403 && response.status !== 429) return null;
  const retryAfter = Number(response.header('retry-after'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return now + Math.min(retryAfter * 1000, MAX_PAUSE_MS);
  }
  if (response.header('x-ratelimit-remaining') !== '0') return null;
  const reset = Number(response.header('x-ratelimit-reset')) * 1000;
  if (!Number.isFinite(reset) || reset <= now) return null;
  return Math.min(reset, now + MAX_PAUSE_MS);
}

function count(response: GitHubResponse, name: string): number | null {
  const text = response.header(name);
  const value = text === null || text === '' ? Number.NaN : Number(text);
  return Number.isFinite(value) ? value : null;
}

function budgetOf(response: GitHubResponse): Budget | null {
  const resource = response.header('x-ratelimit-resource');
  if (resource !== null && resource !== 'core') return null;
  const remaining = count(response, 'x-ratelimit-remaining');
  const limit = count(response, 'x-ratelimit-limit');
  const reset = count(response, 'x-ratelimit-reset');
  if (remaining === null || limit === null || reset === null || limit <= 0) return null;
  return { remaining, limit, resetAt: reset * 1000 };
}

export class GitHubBackoff extends GitHubApiError {
  constructor(
    message: string,
    readonly until: number,
    readonly method: GitHubMethod | null,
  ) {
    super(429, message);
  }
}

function limitError(until: number, method: GitHubMethod | null): GitHubApiError {
  const time = new Date(until).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
  return new GitHubBackoff(
    `GitHub's rate limit is used up. Try again after ${time}.`,
    until,
    method,
  );
}

export function runningLow(limit: RateLimit, now: number): boolean {
  const budget = limit.budget;
  if (!budget || now >= budget.resetAt) return false;
  return budget.remaining < budget.limit * LOW_SHARE;
}

export function honouringRateLimit(
  request: GitHubRequest,
  limit: RateLimit,
  now: () => number,
  connection: GitHubMethod | null = null,
): GitHubRequest {
  return async (method, path, body, headers) => {
    if (now() < limit.until) throw limitError(limit.until, connection);
    const response = await request(method, path, body, headers);
    limit.budget = budgetOf(response) ?? limit.budget ?? null;
    const until = pauseUntil(response, now());
    if (until === null) return response;
    limit.until = until;
    throw limitError(until, connection);
  };
}
