import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadFile, remoteSize } from './download.ts';

const LIMITS = { maxDownloadBytes: 1000, maxRedirects: 3, stallMs: 2000 };
const ADDRESS = 'https://files.test/demo';

let folder: string;
let server: Server;
let answer: RequestListener;
let asked: string[];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'agent-download-'));
  asked = [];
  server = createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`);
    answer(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(folder, { recursive: true, force: true });
});

const localFetch: typeof fetch = (input, init) => {
  const { pathname, search } = new URL(String(input));
  const { port } = server.address() as AddressInfo;
  return fetch(`http://127.0.0.1:${port}${pathname}${search}`, init);
};

function download(change: Partial<Parameters<typeof downloadFile>[0]> = {}) {
  return downloadFile({
    address: ADDRESS,
    partial: join(folder, 'download.partial'),
    file: join(folder, 'download'),
    fetch: localFetch,
    limits: LIMITS,
    signal: new AbortController().signal,
    onProgress: () => {},
    ...change,
  });
}

async function refused(reason: string, change?: Partial<Parameters<typeof downloadFile>[0]>) {
  await expect(download(change)).rejects.toMatchObject({ name: 'AgentInstallError', reason });
  expect(await readdir(folder)).toEqual([]);
}

const redirect =
  (location: string): RequestListener =>
  (_request, response) =>
    response.writeHead(302, { location }).end();

it('saves the whole file under its final name and reports progress', async () => {
  answer = (_request, response) => response.writeHead(200, { 'content-length': 5 }).end('spark');
  const onProgress = vi.fn();
  await download({ onProgress });
  expect(await readdir(folder)).toEqual(['download']);
  expect(await readFile(join(folder, 'download'), 'utf8')).toBe('spark');
  expect(onProgress).toHaveBeenLastCalledWith(5, 5);
});

it('accepts an answer that gives no size', async () => {
  answer = (_request, response) => {
    response.write('spa');
    response.end('rk');
  };
  const onProgress = vi.fn();
  await download({ onProgress });
  expect(onProgress).toHaveBeenLastCalledWith(5, null);
});

describe('redirects', () => {
  it('are followed over https, relative ones too', async () => {
    answer = (request, response) => {
      if (request.url === '/demo')
        return redirect('https://cdn.test/one?file=2')(request, response);
      if (request.url === '/one?file=2') return redirect('/two')(request, response);
      response.end('spark');
    };
    await download();
    expect(asked).toEqual(['GET /demo', 'GET /one?file=2', 'GET /two']);
  });

  it.each(['http://files.test/demo', 'file:///etc/passwd', 'https://me:pw@files.test/', '//[bad'])(
    'to %s are refused',
    async (location) => {
      answer = redirect(location);
      await refused('refused_address');
      expect(asked).toHaveLength(1);
    },
  );

  it('stop after the limit', async () => {
    answer = redirect('/demo');
    await refused('refused_address');
    expect(asked).toHaveLength(LIMITS.maxRedirects + 1);
  });

  it('never start from an address that isn’t https', async () => {
    await refused('refused_address', { address: 'http://files.test/demo' });
    expect(asked).toEqual([]);
  });
});

describe('a download that goes wrong', () => {
  it('is refused before it starts when it says it is too large', async () => {
    answer = (_request, response) => {
      response.writeHead(200, { 'content-length': 1001 });
      response.flushHeaders();
    };
    await refused('too_large');
  });

  it('is stopped when it grows too large without saying so', async () => {
    answer = (_request, response) => {
      const timer = setInterval(() => response.write('x'.repeat(400)), 5);
      response.on('close', () => clearInterval(timer));
    };
    await refused('too_large');
  });

  it('is refused when the connection drops part way', async () => {
    answer = (_request, response) => {
      response.writeHead(200, { 'content-length': 100 });
      response.write('spark', () => response.destroy());
    };
    await refused('offline');
  });

  it.each([
    ['shorter', '9'],
    ['longer', '2'],
  ])('is refused when it is %s than it said', async (_name, length) => {
    const lying = () =>
      Promise.resolve(new Response('spark', { headers: { 'content-length': length } }));
    await refused('wrong_size', { fetch: lying });
  });

  it('is refused when it is empty', async () => {
    answer = (_request, response) => response.end();
    await refused('wrong_size');
  });

  it('is stopped when nothing arrives, before or after it starts', async () => {
    const limits = { ...LIMITS, stallMs: 60 };
    answer = () => {};
    await refused('offline', { limits });
    answer = (_request, response) => response.write('spark');
    await refused('offline', { limits });
  });

  it('names the host and the error it answered with', async () => {
    answer = (_request, response) => response.writeHead(404).end('gone');
    await expect(download()).rejects.toMatchObject({
      reason: 'server_error',
      message: 'files.test answered with error 404. Try again later.',
    });
  });

  it('says so when the host can’t be reached', async () => {
    await refused('offline', { fetch: () => Promise.reject(new TypeError('fetch failed')) });
  });

  it('stops with the caller’s own reason when it is cancelled', async () => {
    const cancel = new AbortController();
    const reason = new Error('cancelled by the user');
    const closed = new Promise<void>((resolve) => {
      answer = (_request, response) => {
        response.on('close', resolve);
        response.write('spark');
      };
    });
    const onProgress = (received: number) => received > 0 && cancel.abort(reason);
    await expect(download({ signal: cancel.signal, onProgress })).rejects.toBe(reason);
    await closed;
    expect(await readdir(folder)).toEqual([]);
  });
});

describe('the size before a download', () => {
  const size = (address = ADDRESS) =>
    remoteSize(address, {
      fetch: localFetch,
      limits: LIMITS,
      signal: new AbortController().signal,
    });

  it('comes from the headers alone, after redirects', async () => {
    answer = (request, response) => {
      if (request.url === '/demo') return redirect('/file')(request, response);
      response.writeHead(200, { 'content-length': 321 }).end();
    };
    expect(await size()).toBe(321);
    expect(asked).toEqual(['HEAD /demo', 'HEAD /file']);
  });

  it('is unknown on any failure', async () => {
    answer = (_request, response) => response.writeHead(405).end();
    expect(await size()).toBeNull();
    answer = redirect('http://files.test/file');
    expect(await size()).toBeNull();
    expect(await size('http://files.test/demo')).toBeNull();
  });
});
