import type { z } from 'zod';

export const HOSTED_REQUEST_TIMEOUT_MS = 15_000;
const MESSAGE_MAX = 300;

export type HostedSparkFailure =
  'unreachable' | 'timed-out' | 'signed-out' | 'refused' | 'bad-response';

export class HostedSparkError extends Error {
  readonly kind: HostedSparkFailure;
  readonly status: number | null;

  constructor(kind: HostedSparkFailure, message: string, status: number | null = null) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

export interface HostedTarget {
  name: string;
  origin: string;
}

export interface HostedCall {
  method?: 'GET' | 'POST';
  body?: unknown;
  token?: string | null;
  timeoutMs?: number;
}

function plainMessage(data: unknown): string | null {
  const error = (data as { error?: unknown } | null)?.error;
  if (typeof error !== 'string') return null;
  const text = error.replace(/\p{Cc}/gu, ' ').trim();
  return text === '' ? null : text.slice(0, MESSAGE_MAX);
}

function urlOf(target: HostedTarget, path: string): string {
  const url = new URL(path, target.origin);
  if (url.origin !== target.origin) throw new Error('Hosted Spark path left its origin.');
  return url.toString();
}

function transportFailure(target: HostedTarget, error: unknown): HostedSparkError {
  if ((error as Error).name === 'TimeoutError') {
    return new HostedSparkError('timed-out', `${target.name} took too long to answer.`);
  }
  return new HostedSparkError('unreachable', `${target.name} can’t be reached.`);
}

const UNREADABLE = Symbol('unreadable');

function jsonOf(text: string): unknown {
  if (text.trim() === '') return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return UNREADABLE;
  }
}

export async function hostedCall<T>(
  fetchFn: typeof fetch,
  target: HostedTarget,
  path: string,
  schema: z.ZodType<T>,
  { method = 'GET', body, token = null, timeoutMs = HOSTED_REQUEST_TIMEOUT_MS }: HostedCall = {},
): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const url = urlOf(target, path);
  let response: Response;
  let text: string;
  try {
    response = await fetchFn(url, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = await response.text();
  } catch (error) {
    throw transportFailure(target, error);
  }
  const data = jsonOf(text);
  if (response.status === 401) {
    throw new HostedSparkError('signed-out', `Sign in to ${target.name} again.`, 401);
  }
  if (!response.ok) {
    const message = plainMessage(data) ?? `${target.name} refused that (${response.status}).`;
    throw new HostedSparkError('refused', message, response.status);
  }
  const parsed = data === UNREADABLE ? null : schema.safeParse(data);
  if (!parsed?.success) {
    throw new HostedSparkError('bad-response', `${target.name} sent an answer Spark can’t read.`);
  }
  return parsed.data;
}
