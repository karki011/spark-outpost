import { z } from 'zod';
import { apiBaseFor, parseRemoteUrl, type RemoteRepo } from '../../ship/remote.ts';
import type { HostedRepository } from '../run-settings.ts';

const API_TIMEOUT_MS = 30_000;

export class PullRequestError extends Error {}

export interface OpenedPull {
  number: number;
  url: string;
  created: boolean;
}

export interface PullRequestAsk {
  branch: string;
  base: string;
  title: string;
  body: string;
}

const pullSchema = z.object({ number: z.number().int().positive(), html_url: z.string() });

export function remoteOf(repository: HostedRepository): RemoteRepo | null {
  return parseRemoteUrl(repository.url);
}

function headers(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'spark-outpost',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function call(
  fetchFn: typeof fetch,
  url: string,
  token: string,
  signal: AbortSignal,
  body?: unknown,
): Promise<Response> {
  return fetchFn(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...headers(token),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? null : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(API_TIMEOUT_MS)]),
  });
}

function pullOf(value: unknown, repo: RemoteRepo): { number: number; url: string } {
  const pull = pullSchema.parse(value);
  const url = new URL(pull.html_url);
  if (url.protocol !== 'https:' || url.host !== repo.host) {
    throw new PullRequestError('the host answered with an unexpected address');
  }
  return { number: pull.number, url: url.toString() };
}

export async function speaksGitHub(
  fetchFn: typeof fetch,
  repo: RemoteRepo,
  token: string,
  signal: AbortSignal,
): Promise<boolean> {
  if (repo.host === 'github.com') return true;
  const response = await call(fetchFn, `${apiBaseFor(repo.host)}/meta`, token, signal).catch(
    () => null,
  );
  if (!response?.ok) return false;
  const meta = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  return typeof meta?.installed_version === 'string';
}

async function openPull(
  fetchFn: typeof fetch,
  repo: RemoteRepo,
  token: string,
  branch: string,
  signal: AbortSignal,
): Promise<{ number: number; url: string } | null> {
  const query = new URLSearchParams({ state: 'open', head: `${repo.owner}:${branch}` });
  const url = `${apiBaseFor(repo.host)}/repos/${repo.owner}/${repo.name}/pulls?${query}`;
  const response = await call(fetchFn, url, token, signal);
  if (!response.ok) throw new PullRequestError(`the host answered ${response.status}`);
  const listed = z.array(z.unknown()).parse(await response.json());
  return listed[0] === undefined ? null : pullOf(listed[0], repo);
}

export async function openOrFindPull(
  fetchFn: typeof fetch,
  repo: RemoteRepo,
  token: string,
  ask: PullRequestAsk,
  signal: AbortSignal,
): Promise<OpenedPull> {
  const existing = await openPull(fetchFn, repo, token, ask.branch, signal);
  if (existing) return { ...existing, created: false };
  const url = `${apiBaseFor(repo.host)}/repos/${repo.owner}/${repo.name}/pulls`;
  const response = await call(fetchFn, url, token, signal, {
    title: ask.title,
    head: ask.branch,
    base: ask.base,
    body: ask.body,
  });
  if (response.status === 422) {
    const raced = await openPull(fetchFn, repo, token, ask.branch, signal);
    if (raced) return { ...raced, created: false };
  }
  if (!response.ok) throw new PullRequestError(`the host answered ${response.status}`);
  return { ...pullOf(await response.json(), repo), created: true };
}
