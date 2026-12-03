import request from 'supertest';
import { expect } from 'vitest';
import { createApp, type AppOptions } from '../src/api/app.ts';
import { hostedAccess } from '../src/hosted/access.ts';
import type { HostedSettings } from '../src/hosted/settings.ts';
import type { SecretStore } from '../src/setup/secrets.ts';
import { testAppOptions } from './app-support.ts';
import { CLIENT_ID, CLIENT_SECRET, fakeIssuer, type FakeIssuer } from './fake-oidc-issuer.ts';
import type { TestDb } from './support.ts';

export const PUBLIC_HOST = 'spark.example.com';
export const PUBLIC_ORIGIN = `https://${PUBLIC_HOST}`;

export const SETTINGS: HostedSettings = {
  publicOrigin: PUBLIC_ORIGIN,
  publicHost: PUBLIC_HOST,
  name: 'Team Spark',
  issuer: 'https://issuer.test',
  clientId: CLIENT_ID,
  clientSecret: CLIENT_SECRET,
  adminEmails: ['admin@example.com'],
  allowedEmails: ['@example.com'],
  allowMissingEmailVerified: false,
};

export type HostedApp = ReturnType<typeof createApp>;

export interface HostedAppChoices {
  settings?: Partial<HostedSettings>;
  webRoot?: string;
  hostedRuns?: AppOptions['hostedRuns'];
  fixedRunProvider?: string | null;
  secrets?: SecretStore;
}

export function createHostedApp(
  t: TestDb,
  issuer: FakeIssuer = fakeIssuer(),
  { settings = {}, webRoot, hostedRuns, fixedRunProvider, secrets }: HostedAppChoices = {},
) {
  return createApp({
    ...testAppOptions(t, {
      ...(hostedRuns ? { hostedRuns } : {}),
      ...(fixedRunProvider === undefined ? {} : { fixedRunProvider }),
      ...(secrets ? { secrets } : {}),
    }),
    ...(webRoot ? { webRoot } : {}),
    hosted: hostedAccess({ ...SETTINGS, ...settings }, issuer.fetch),
  });
}

export type HostedMethod = 'get' | 'head' | 'post' | 'put' | 'patch' | 'delete';

export function hostedRequest(
  app: HostedApp,
  method: HostedMethod,
  path: string,
  cookie: string | null = null,
) {
  const sent = request(app)[method](path).connect('::1').set('Host', PUBLIC_HOST);
  if (cookie) sent.set('Cookie', cookie);
  if (method === 'get' || method === 'head') return sent;
  return sent.set('Origin', PUBLIC_ORIGIN).send({});
}

function cookiePair(setCookie: string[] | string | undefined, name: string): string {
  const all = [setCookie ?? []].flat();
  const found = all.find((cookie) => cookie.startsWith(`${name}=`));
  expect(found, `${name} cookie`).toBeDefined();
  return found!.split(';')[0]!;
}

export interface SignedIn {
  cookie: string;
  token: string;
}

export async function signIn(
  app: HostedApp,
  issuer: FakeIssuer,
  email = 'member@example.com',
): Promise<SignedIn> {
  issuer.answerWith(({ form }) => {
    const nonce = issuer.nonceForCode(form.get('code') ?? '');
    return issuer.idToken(nonce, { email, sub: `sub-${email}` });
  });
  const started = await hostedRequest(app, 'get', '/api/hosted/sign-in').expect(302);
  const browser = cookiePair(started.headers['set-cookie'], '__Host-spark-sign-in');
  const { code, state } = issuer.authorize(started.headers.location as string);
  const back = await hostedRequest(app, 'get', `/api/hosted/callback?code=${code}&state=${state}`)
    .set('Cookie', browser)
    .expect(302);
  expect(back.headers.location).toBe('/');
  const cookie = cookiePair(back.headers['set-cookie'], '__Host-spark-session');
  return { cookie, token: cookie.split('=')[1]! };
}
