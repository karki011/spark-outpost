import { redactText } from '../../audit/redact.ts';
import type { RunCommand } from '../../setup/command.ts';
import {
  GitHubApiError,
  type GitHubBody,
  type GitHubBodyValue,
  type GitHubRequest,
  type GitHubResponse,
} from './connection.ts';

const REQUEST_TIMEOUT_MS = 20_000;
const GH_TIMEOUT_MS = 30_000;
const USER_AGENT = 'Spark-Outpost';

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function endpointFor(apiBase: string, path: string): string {
  const base = path === '/graphql' ? apiBase.replace(/\/api\/v3$/, '/api') : apiBase;
  return `${base}${path}`;
}

export function tokenRequest(
  apiBase: string,
  token: string,
  fetchImpl: typeof fetch,
): GitHubRequest {
  return async (method, path, body, headers) => {
    let response: Response;
    try {
      response = await fetchImpl(endpointFor(apiBase, path), {
        method,
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${token}`,
          'x-github-api-version': '2022-11-28',
          'user-agent': USER_AGENT,
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...headers,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new GitHubApiError(0, "Couldn't reach GitHub. Check your connection, then try again.");
    }
    const data = parseJson(await response.text());
    return {
      status: response.status,
      data,
      header: (name) => response.headers.get(name),
    };
  };
}

function fieldArg(key: string, value: string | number | boolean): string[] {
  return typeof value === 'string' ? ['-f', `${key}=${value}`] : ['-F', `${key}=${String(value)}`];
}

function valueArgs(key: string, value: GitHubBodyValue): string[] {
  if (typeof value !== 'object') return fieldArg(key, value);
  return value.flatMap((item) =>
    Object.entries(item).flatMap(([field, inner]) => fieldArg(`${key}[][${field}]`, inner)),
  );
}

function fieldArgs(body: GitHubBody | undefined): string[] {
  if (!body) return [];
  return Object.entries(body).flatMap(([key, value]) => valueArgs(key, value));
}

const HTTP_STATUS = /\bHTTP (\d{3})\b/;
const STATUS_LINE = /^HTTP\/[\d.]+ (\d{3})\b/;

function ghDetail(stderr: string): string {
  const line = redactText(stderr).trim().split('\n').at(-1)?.slice(0, 200);
  return line ? ` (${line})` : '';
}

function headerArgs(headers: Record<string, string> | undefined): string[] {
  return Object.entries(headers ?? {}).flatMap(([name, value]) => ['-H', `${name}: ${value}`]);
}

export function parseGhAnswer(stdout: string): GitHubResponse | null {
  const status = Number(STATUS_LINE.exec(stdout)?.[1] ?? 0);
  if (!status) return null;
  const normal = stdout.replace(/\r\n/g, '\n');
  const split = normal.indexOf('\n\n');
  const head = split < 0 ? normal : normal.slice(0, split);
  const found = new Map<string, string>();
  for (const line of head.split('\n').slice(1)) {
    const colon = line.indexOf(':');
    if (colon > 0)
      found.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return {
    status,
    data: split < 0 ? null : parseJson(normal.slice(split + 2)),
    header: (name) => found.get(name.toLowerCase()) ?? null,
  };
}

export function ghCliRequest(ghPath: string, host: string, run: RunCommand): GitHubRequest {
  return async (method, path, body, headers): Promise<GitHubResponse> => {
    const result = await run(
      ghPath,
      [
        'api',
        '-i',
        '--hostname',
        host,
        '-X',
        method,
        path.replace(/^\//, ''),
        ...headerArgs(headers),
        ...fieldArgs(body),
      ],
      GH_TIMEOUT_MS,
    );
    const answer = parseGhAnswer(result.stdout);
    if (answer) return answer;
    const data = parseJson(result.stdout);
    if (result.code === 0) return { status: 200, data, header: () => null };
    const status = Number(HTTP_STATUS.exec(result.stderr)?.[1] ?? 0);
    if (!status) {
      throw new GitHubApiError(
        0,
        result.timedOut
          ? 'The gh CLI took too long to answer.'
          : `The gh CLI could not reach GitHub${ghDetail(result.stderr)}. Run \`gh auth status\` in a terminal to check your login.`,
      );
    }
    return { status, data, header: () => null };
  };
}
