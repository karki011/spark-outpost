import request from 'supertest';
import { expect } from 'vitest';
import { newPkce, type Pkce } from '../src/setup/pkce.ts';
import { PUBLIC_HOST, PUBLIC_ORIGIN, hostedRequest, type HostedApp } from './hosted-support.ts';

export const REDIRECT_URI = 'http://127.0.0.1:43210/hosted-spark/callback';

export function authorizePath(pkce: Pkce, overrides: Record<string, string> = {}): string {
  const params = new URLSearchParams({
    redirect_uri: REDIRECT_URI,
    state: pkce.state,
    code_challenge: pkce.challenge,
    code_challenge_method: 'S256',
    device: 'Maya’s MacBook',
    ...overrides,
  });
  return `/api/hosted/app/authorize?${params.toString()}`;
}

export function bearerRequest(
  app: HostedApp,
  method: 'get' | 'head' | 'post' | 'put' | 'patch' | 'delete',
  path: string,
  token: string,
) {
  const client = request(app);
  const sent = client[method](path)
    .connect('::1')
    .set('Host', PUBLIC_HOST)
    .set('Authorization', `Bearer ${token}`);
  return method === 'get' || method === 'head' ? sent : sent.send({});
}

export function tokenRequest(app: HostedApp, body: Record<string, string>) {
  return request(app)
    .post('/api/hosted/app/token')
    .connect('::1')
    .set('Host', PUBLIC_HOST)
    .send(body);
}

export async function startRequest(app: HostedApp, pkce: Pkce): Promise<string> {
  const started = await hostedRequest(app, 'get', authorizePath(pkce)).expect(302);
  const location = started.headers.location as string;
  expect(location).toMatch(/^\/connect-app\/[A-Za-z0-9_-]{43}$/);
  return location.slice('/connect-app/'.length);
}

export async function accountOf(app: HostedApp, id: string, cookie: string): Promise<string> {
  const view = await hostedRequest(app, 'get', `/api/hosted/app/requests/${id}`, cookie).expect(
    200,
  );
  return view.body.account as string;
}

export function answer(
  app: HostedApp,
  id: string,
  cookie: string,
  choice: 'allow' | 'cancel',
  account: string,
) {
  return request(app)
    .post(`/api/hosted/app/requests/${id}`)
    .connect('::1')
    .set('Host', PUBLIC_HOST)
    .set('Origin', PUBLIC_ORIGIN)
    .set('Cookie', cookie)
    .send({ answer: choice, account });
}

export interface Allowed {
  pkce: Pkce;
  code: string;
}

export async function allowedCode(app: HostedApp, cookie: string): Promise<Allowed> {
  const pkce = newPkce();
  const id = await startRequest(app, pkce);
  const allowed = await answer(app, id, cookie, 'allow', await accountOf(app, id, cookie)).expect(
    200,
  );
  const redirect = new URL(allowed.body.redirect as string);
  expect(`${redirect.origin}${redirect.pathname}`).toBe(REDIRECT_URI);
  expect(redirect.searchParams.get('state')).toBe(pkce.state);
  return { pkce, code: redirect.searchParams.get('code')! };
}

export async function appToken(app: HostedApp, cookie: string): Promise<string> {
  const { pkce, code } = await allowedCode(app, cookie);
  const exchanged = await tokenRequest(app, {
    code,
    code_verifier: pkce.verifier,
    redirect_uri: REDIRECT_URI,
  }).expect(200);
  return exchanged.body.token as string;
}
