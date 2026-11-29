import { connect } from 'node:net';

export type LoopbackListening = (port: number) => Promise<boolean>;

const LOOPBACK_HOSTS = ['127.0.0.1', '::1'];
const LOOPBACK_HANDLER = /^http:\/\/(?:127\.0\.0\.1|localhost):(\d{1,5})$/;
const HIGHEST_PORT = 65_535;

export function loopbackPortOf(handler: string): number | null {
  const digits = LOOPBACK_HANDLER.exec(handler)?.[1];
  if (digits === undefined) return null;
  const port = Number(digits);
  return port >= 1 && port <= HIGHEST_PORT ? port : null;
}

export function refusedConnection(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'ECONNREFUSED';
}

function accepts(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const settle = (mayListen: boolean) => {
      socket.destroy();
      resolve(mayListen);
    };
    socket.setTimeout(timeoutMs, () => settle(true));
    socket.once('connect', () => settle(true));
    socket.once('error', (error) => settle(!refusedConnection(error)));
  });
}

export function loopbackListening(timeoutMs: number): LoopbackListening {
  return async (port) => {
    const answers = await Promise.all(LOOPBACK_HOSTS.map((host) => accepts(host, port, timeoutMs)));
    return answers.includes(true);
  };
}
