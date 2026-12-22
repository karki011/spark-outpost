import { open, rename, rm } from 'node:fs/promises';
import { AgentInstallError } from './engine-types.ts';
import { sizeWords, type InstallLimits } from './limits.ts';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

type DownloadLimits = Pick<InstallLimits, 'maxDownloadBytes' | 'maxRedirects' | 'stallMs'>;

interface RequestDeps {
  fetch: typeof fetch;
  limits: DownloadLimits;
  signal: AbortSignal;
}

export interface DownloadJob extends RequestDeps {
  address: string;
  partial: string;
  file: string;
  onProgress: (receivedBytes: number, totalBytes: number | null) => void;
}

function offline(host: string): AgentInstallError {
  return new AgentInstallError(
    'offline',
    `Spark lost or couldn’t open the connection to ${host}. Check your internet connection, then try again.`,
  );
}

function wrongSize(): AgentInstallError {
  return new AgentInstallError(
    'wrong_size',
    'The download stopped early or has the wrong size. Try again.',
  );
}

function httpsAddress(address: string, base?: URL): URL {
  const url = URL.parse(address, base?.href);
  if (url?.protocol === 'https:' && !url.username && !url.password) return url;
  throw new AgentInstallError(
    'refused_address',
    'The download leads to an address that isn’t https, so Spark didn’t follow it.',
  );
}

async function patiently<T>(work: () => Promise<T>, url: URL, deps: RequestDeps): Promise<T> {
  const { signal, limits } = deps;
  signal.throwIfAborted();
  let settle = () => {};
  const interrupted = new Promise<never>((_resolve, reject) => {
    const abort = () => reject(signal.reason);
    const timer = setTimeout(() => {
      reject(
        new AgentInstallError(
          'offline',
          `${url.host} sent nothing for ${Math.ceil(limits.stallMs / 1000)} seconds. Try again.`,
        ),
      );
    }, limits.stallMs);
    signal.addEventListener('abort', abort, { once: true });
    settle = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    };
  });
  const answer = work().catch((error: unknown) => {
    signal.throwIfAborted();
    throw error instanceof AgentInstallError ? error : offline(url.host);
  });
  try {
    return await Promise.race([answer, interrupted]);
  } finally {
    settle();
    answer.catch(() => {});
  }
}

function discardBody(response: Response): void {
  response.body?.cancel().catch(() => {});
}

interface Answer {
  response: Response;
  url: URL;
  stop: () => void;
}

async function request(
  method: 'GET' | 'HEAD',
  address: string,
  deps: RequestDeps,
): Promise<Answer> {
  let url = httpsAddress(address);
  const connection = new AbortController();
  const stop = () => connection.abort();
  try {
    for (let redirects = 0; redirects <= deps.limits.maxRedirects; redirects += 1) {
      const current = url;
      const response = await patiently(
        () =>
          deps.fetch(current.href, {
            method,
            redirect: 'manual',
            credentials: 'omit',
            headers: { 'accept-encoding': 'identity' },
            signal: connection.signal,
          }),
        current,
        deps,
      );
      if (!REDIRECTS.has(response.status)) {
        if (response.status === 200) return { response, url, stop };
        discardBody(response);
        throw new AgentInstallError(
          'server_error',
          `${url.host} answered with error ${response.status}. Try again later.`,
        );
      }
      discardBody(response);
      url = httpsAddress(response.headers.get('location') ?? '', url);
    }
    throw new AgentInstallError(
      'refused_address',
      `The download was sent on more than ${deps.limits.maxRedirects} times, so Spark stopped.`,
    );
  } catch (error) {
    stop();
    throw error;
  }
}

function declaredSize({ headers }: Response): number | null {
  const encoding = headers.get('content-encoding');
  if (encoding && encoding !== 'identity') return null;
  const length = headers.get('content-length');
  return length && /^\d{1,15}$/.test(length) ? Number(length) : null;
}

function checkSize(bytes: number, limit: number): void {
  if (bytes <= limit) return;
  throw new AgentInstallError(
    'too_large',
    `The download is larger than ${sizeWords(limit)}, which is Spark’s limit.`,
  );
}

async function receive(
  { response, url }: Answer,
  job: DownloadJob,
  write: (bytes: Uint8Array) => Promise<void>,
): Promise<void> {
  const total = declaredSize(response);
  if (total !== null) checkSize(total, job.limits.maxDownloadBytes);
  if (!response.body) throw wrongSize();
  const reader = response.body.getReader();
  let received = 0;
  job.onProgress(0, total || null);
  try {
    for (;;) {
      const { done, value } = await patiently(() => reader.read(), url, job);
      if (done) break;
      received += value.byteLength;
      checkSize(received, job.limits.maxDownloadBytes);
      if (total !== null && received > total) throw wrongSize();
      await write(value);
      job.onProgress(received, total);
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  if (received === 0 || (total !== null && received !== total)) throw wrongSize();
}

export async function downloadFile(job: DownloadJob): Promise<void> {
  const answer = await request('GET', job.address, job);
  try {
    const handle = await open(job.partial, 'w', 0o600);
    try {
      await receive(answer, job, (bytes) => handle.appendFile(bytes));
      await handle.sync();
    } finally {
      await handle.close();
    }
    job.signal.throwIfAborted();
    await rename(job.partial, job.file);
  } catch (error) {
    await rm(job.partial, { force: true });
    throw error;
  } finally {
    answer.stop();
  }
}

export async function remoteSize(address: string, deps: RequestDeps): Promise<number | null> {
  try {
    const { response, stop } = await request('HEAD', address, deps);
    stop();
    return declaredSize(response) || null;
  } catch {
    return null;
  }
}
