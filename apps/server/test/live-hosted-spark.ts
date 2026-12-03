import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { newSecret, secretHash } from '../src/remote/session.ts';
import { createSession, recordSignIn } from '../src/hosted/store.ts';
import type { AppOptions } from '../src/api/app.ts';
import { fakeIssuer } from './fake-oidc-issuer.ts';
import { SETTINGS, createHostedApp } from './hosted-support.ts';
import type { TestDb } from './support.ts';

export interface LiveHostedSpark {
  origin: string;
  close(): Promise<void>;
  browserCookie(email?: string): Promise<string>;
}

export async function startLiveHostedSpark(
  t: TestDb,
  hostedRuns?: AppOptions['hostedRuns'],
): Promise<LiveHostedSpark> {
  let handler: RequestListener = (_req, res) => res.writeHead(503).end();
  const server: Server = createServer((req, res) => handler(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${port}`;
  const app = createHostedApp(t, fakeIssuer(), {
    settings: { publicOrigin: origin, publicHost: `127.0.0.1:${port}` },
    ...(hostedRuns ? { hostedRuns } : {}),
  });
  handler = app;
  return {
    origin,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
    async browserCookie(email = 'member@example.com') {
      const userId = await recordSignIn(t.db, t.workspaceId, {
        issuer: SETTINGS.issuer,
        subject: `sub-${email}`,
        email,
        name: 'Test Member',
        role: 'member',
      });
      const token = newSecret();
      await createSession(t.db, userId, secretHash(token));
      return `__Host-spark-session=${token}`;
    },
  };
}

export async function allowInBrowser(
  live: LiveHostedSpark,
  authorizeUrl: string,
  cookie: string,
): Promise<void> {
  const started = await fetch(authorizeUrl, { redirect: 'manual' });
  const page = started.headers.get('location') ?? '';
  const id = page.split('/').at(-1)!;
  const view = await fetch(`${live.origin}/api/hosted/app/requests/${id}`, {
    headers: { origin: live.origin, cookie },
  });
  const { account } = (await view.json()) as { account: string };
  const answered = await fetch(`${live.origin}/api/hosted/app/requests/${id}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: live.origin, cookie },
    body: JSON.stringify({ answer: 'allow', account }),
  });
  const { redirect } = (await answered.json()) as { redirect: string };
  await fetch(redirect);
}
