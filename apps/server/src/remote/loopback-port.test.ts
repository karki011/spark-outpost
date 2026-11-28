import { createServer, type AddressInfo, type Server } from 'node:net';
import { describe, expect, it } from 'vitest';
import { loopbackListening, loopbackPortOf, refusedConnection } from './loopback-port.ts';

function listeningOn(host: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, host, () => resolve(server));
  });
}

const closed = (server: Server) => new Promise((resolve) => server.close(resolve));
const portOf = (server: Server) => (server.address() as AddressInfo).port;

describe('the loopback port of a Serve handler', () => {
  it('is the port of a plain http target on this computer', () => {
    expect(loopbackPortOf('http://127.0.0.1:32391')).toBe(32391);
    expect(loopbackPortOf('http://localhost:8080')).toBe(8080);
  });

  it('is none for anything else', () => {
    for (const handler of [
      'http://127.0.0.1:32391/',
      'http://127.0.0.1:32391/app',
      'http://127.0.0.1:32391?x=1',
      'http://127.0.0.1',
      'http://127.0.0.1:0',
      'http://127.0.0.1:65536',
      'https://127.0.0.1:32391',
      'https+insecure://127.0.0.1:32391',
      'http://127.0.0.2:32391',
      'http://192.168.1.20:32391',
      'http://user@127.0.0.1:32391',
      'http://localhost.example.com:32391',
      'HTTP://LOCALHOST:32391',
      '/Users/someone/site',
      '',
    ]) {
      expect([handler, loopbackPortOf(handler)]).toEqual([handler, null]);
    }
  });
});

describe('checking a loopback port', () => {
  const listening = loopbackListening(500);

  it('finds a listener, and none once it has closed', async () => {
    const server = await listeningOn('127.0.0.1');
    const port = portOf(server);

    expect(await listening(port)).toBe(true);
    await closed(server);
    expect(await listening(port)).toBe(false);
  });

  it('reads only a refused connection as no listener', () => {
    expect(refusedConnection(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }))).toBe(
      true,
    );
    expect(refusedConnection(Object.assign(new Error('files'), { code: 'EMFILE' }))).toBe(false);
    expect(refusedConnection(new Error('unknown'))).toBe(false);
    expect(refusedConnection(null)).toBe(false);
  });
});
