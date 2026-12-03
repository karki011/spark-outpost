import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createConversation } from '../src/persistence/conversations.ts';
import { newPkce } from '../src/setup/pkce.ts';
import { sendDo } from './approval-support.ts';
import { COOKIE_ONLY_ROUTES, PUBLIC_ROUTES, SIGNED_IN_ROUTES } from '../src/hosted/access.ts';
import { sweepHostedSessions } from '../src/hosted/session-roles.ts';
import { fakeIssuer, type FakeIssuer } from './fake-oidc-issuer.ts';
import {
  REDIRECT_URI,
  accountOf,
  allowedCode,
  answer,
  appToken,
  authorizePath,
  bearerRequest,
  startRequest,
  tokenRequest,
} from './hosted-app-support.ts';
import {
  SETTINGS,
  createHostedApp,
  hostedRequest,
  signIn,
  type HostedApp,
} from './hosted-support.ts';
import { registeredRoutes } from './remote-routes-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const ID = '0198c0de-0000-7000-8000-000000000001';
const SIGNED_IN = new Set<string>(SIGNED_IN_ROUTES);

let t: TestDb;
let issuer: FakeIssuer;
let app: HostedApp;

beforeEach(async () => {
  t = await createTestDb();
  issuer = fakeIssuer();
  app = createHostedApp(t, issuer);
});

afterEach(async () => {
  await t.cleanup();
});

function filled(route: string): ['get' | 'post' | 'put' | 'patch' | 'delete', string] {
  const [method, path] = route.split(' ') as [string, string];
  return [
    method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete',
    path.replace(/:[A-Za-z]+/g, ID),
  ];
}

describe('connecting the app', () => {
  it('asks a signed-in person, then trades a one-time code for a token kept only as a hash', async () => {
    const { cookie } = await signIn(app, issuer);
    const pkce = newPkce();
    const id = await startRequest(app, pkce);
    const view = await hostedRequest(app, 'get', `/api/hosted/app/requests/${id}`, cookie).expect(
      200,
    );
    expect(view.body).toMatchObject({
      device: 'Maya’s MacBook',
      sparkName: 'Team Spark',
      email: 'member@example.com',
    });
    const allowed = await answer(app, id, cookie, 'allow', view.body.account as string).expect(200);
    const code = new URL(allowed.body.redirect as string).searchParams.get('code')!;
    const exchanged = await tokenRequest(app, {
      code,
      code_verifier: pkce.verifier,
      redirect_uri: REDIRECT_URI,
    }).expect(200);
    const token = exchanged.body.token as string;
    const me = await bearerRequest(app, 'get', '/api/hosted/me', token).expect(200);
    expect(me.body).toMatchObject({ email: 'member@example.com', sparkName: 'Team Spark' });
    await bearerRequest(app, 'get', '/api/spark-run/runs', token).expect(200);
    const rows = await t.db.query(`SELECT * FROM hosted_app_tokens`);
    expect(rows.rows).toHaveLength(1);
    expect(JSON.stringify(rows.rows)).not.toContain(token);
    expect(rows.rows[0]).toMatchObject({ device: 'Maya’s MacBook' });
    expect((await t.db.query(`SELECT 1 FROM hosted_app_requests`)).rowCount).toBe(0);
  });

  it('returns to the confirmation after sign-in when the person was signed out', async () => {
    const pkce = newPkce();
    const started = await hostedRequest(app, 'get', authorizePath(pkce)).expect(302);
    const back = [started.headers['set-cookie']].flat()[0]!.split(';')[0]!;
    const page = await hostedRequest(app, 'get', started.headers.location as string).expect(302);
    const id = (started.headers.location as string).split('/').at(-1)!;
    expect(page.headers.location).toBe(`/api/hosted/sign-in?request=${id}`);
    issuer.answerWith(({ form }) => issuer.idToken(issuer.nonceForCode(form.get('code') ?? '')));
    const signInStart = await hostedRequest(app, 'get', '/api/hosted/sign-in').expect(302);
    const attempt = [signInStart.headers['set-cookie']].flat()[0]!.split(';')[0]!;
    const { code, state } = issuer.authorize(signInStart.headers.location as string);
    const callback = await hostedRequest(
      app,
      'get',
      `/api/hosted/callback?code=${code}&state=${state}`,
    )
      .set('Cookie', `${attempt}; ${back}`)
      .expect(302);
    expect(callback.headers.location).toBe(started.headers.location);
  });

  it('returns to the same request when the session ends before it is answered', async () => {
    const pkce = newPkce();
    const started = await hostedRequest(app, 'get', authorizePath(pkce)).expect(302);
    const id = (started.headers.location as string).split('/').at(-1)!;
    issuer.answerWith(({ form }) => issuer.idToken(issuer.nonceForCode(form.get('code') ?? '')));
    const signInStart = await hostedRequest(app, 'get', `/api/hosted/sign-in?request=${id}`).expect(
      302,
    );
    const cookies = [signInStart.headers['set-cookie']].flat().map((c) => c!.split(';')[0]!);
    expect(cookies.some((cookie) => cookie.endsWith(`=${id}`))).toBe(true);
    const { code, state } = issuer.authorize(signInStart.headers.location as string);
    const callback = await hostedRequest(
      app,
      'get',
      `/api/hosted/callback?code=${code}&state=${state}`,
    )
      .set('Cookie', cookies.join('; '))
      .expect(302);
    expect(callback.headers.location).toBe(started.headers.location);
  });

  it('refuses Allow when the session now holds a different account than the page showed', async () => {
    const first = await signIn(app, issuer);
    const id = await startRequest(app, newPkce());
    const shown = await accountOf(app, id, first.cookie);
    const second = await signIn(app, issuer, 'other@example.com');
    const refused = await answer(app, id, second.cookie, 'allow', shown).expect(409);
    expect(refused.body.error).toMatch(/different account/);
    expect(
      (await t.db.query(`SELECT 1 FROM hosted_app_requests WHERE user_id IS NOT NULL`)).rowCount,
    ).toBe(0);
    const now = await accountOf(app, id, second.cookie);
    expect(now).not.toBe(shown);
    await answer(app, id, second.cookie, 'allow', now).expect(200);
  });

  it('cancels with access_denied and issues nothing', async () => {
    const { cookie } = await signIn(app, issuer);
    const pkce = newPkce();
    const id = await startRequest(app, pkce);
    const account = await accountOf(app, id, cookie);
    const cancelled = await answer(app, id, cookie, 'cancel', account).expect(200);
    const redirect = new URL(cancelled.body.redirect as string);
    expect(redirect.searchParams.get('error')).toBe('access_denied');
    expect(redirect.searchParams.get('code')).toBeNull();
    await answer(app, id, cookie, 'allow', account).expect(404);
  });

  it('returns only to a loopback address on the fixed path', async () => {
    const pkce = newPkce();
    const refused = [
      'https://evil.test/hosted-spark/callback',
      'http://localhost:43210/hosted-spark/callback',
      'http://127.0.0.1/hosted-spark/callback',
      'http://127.0.0.1:80/hosted-spark/callback',
      'http://127.0.0.1:43210/other',
      'http://127.0.0.1:43210/hosted-spark/callback?x=1',
      'http://user@127.0.0.1:43210/hosted-spark/callback',
      'http://127.000.0.1:43210/hosted-spark/callback',
    ];
    for (const redirect of refused) {
      await hostedRequest(app, 'get', authorizePath(pkce, { redirect_uri: redirect })).expect(400);
    }
    const ipv6 = authorizePath(pkce, { redirect_uri: 'http://[::1]:43210/hosted-spark/callback' });
    await hostedRequest(app, 'get', ipv6).expect(302);
    await hostedRequest(app, 'get', authorizePath(pkce, { code_challenge_method: 'plain' })).expect(
      400,
    );
  });

  it('keeps the device name as plain, short text', async () => {
    const { cookie } = await signIn(app, issuer);
    const pkce = newPkce();
    const started = await hostedRequest(
      app,
      'get',
      authorizePath(pkce, { device: `<b>Mac</b>\n${'x'.repeat(120)}` }),
    ).expect(302);
    const id = (started.headers.location as string).split('/').at(-1)!;
    const view = await hostedRequest(app, 'get', `/api/hosted/app/requests/${id}`, cookie);
    expect(view.body.device).toBe(`<b>Mac</b> ${'x'.repeat(49)}`);
  });

  it('confirms only from the page itself, with a browser session', async () => {
    const { cookie } = await signIn(app, issuer);
    const token = await appToken(app, cookie);
    const id = await startRequest(app, newPkce());
    const path = `/api/hosted/app/requests/${id}`;
    await hostedRequest(app, 'post', path).expect(401);
    await bearerRequest(app, 'post', path, token).expect(403);
    await bearerRequest(app, 'get', path, token).expect(403);
    await hostedRequest(app, 'post', path, cookie).set('Origin', 'https://evil.test').expect(403);
    const noOrigin = await answer(app, id, cookie, 'allow', 'any').unset('Origin');
    expect(noOrigin.status).toBe(403);
  });

  it('redeems a code once, with the right verifier and address, before it expires', async () => {
    const { cookie } = await signIn(app, issuer);
    const first = await allowedCode(app, cookie);
    const good = {
      code: first.code,
      code_verifier: first.pkce.verifier,
      redirect_uri: REDIRECT_URI,
    };
    await tokenRequest(app, good).expect(200);
    await tokenRequest(app, good).expect(400);

    const second = await allowedCode(app, cookie);
    await tokenRequest(app, {
      code: second.code,
      code_verifier: newPkce().verifier,
      redirect_uri: REDIRECT_URI,
    }).expect(400);
    await tokenRequest(app, {
      code: second.code,
      code_verifier: second.pkce.verifier,
      redirect_uri: REDIRECT_URI,
    }).expect(400);

    const third = await allowedCode(app, cookie);
    await tokenRequest(app, {
      code: third.code,
      code_verifier: third.pkce.verifier,
      redirect_uri: 'http://127.0.0.1:43211/hosted-spark/callback',
    }).expect(400);

    const fourth = await allowedCode(app, cookie);
    await t.db.query(
      `UPDATE hosted_app_requests SET code_expires_at = now() - interval '1 second'`,
    );
    await tokenRequest(app, {
      code: fourth.code,
      code_verifier: fourth.pkce.verifier,
      redirect_uri: REDIRECT_URI,
    }).expect(400);
    expect((await t.db.query(`SELECT 1 FROM hosted_app_tokens`)).rowCount).toBe(1);
  });

  it('keeps an allowed code redeemable until the code itself expires', async () => {
    const { cookie } = await signIn(app, issuer);
    const allowed = await allowedCode(app, cookie);
    await t.db.query(`UPDATE hosted_app_requests SET expires_at = now() - interval '1 second'`);
    await startRequest(app, newPkce());
    await tokenRequest(app, {
      code: allowed.code,
      code_verifier: allowed.pkce.verifier,
      redirect_uri: REDIRECT_URI,
    }).expect(200);
  });

  it('lets no request be answered after it expires', async () => {
    const { cookie } = await signIn(app, issuer);
    const id = await startRequest(app, newPkce());
    const account = await accountOf(app, id, cookie);
    await t.db.query(`UPDATE hosted_app_requests SET expires_at = now() - interval '1 second'`);
    await hostedRequest(app, 'get', `/api/hosted/app/requests/${id}`, cookie).expect(404);
    await answer(app, id, cookie, 'allow', account).expect(404);
  });
});

describe('an app token', () => {
  it('reaches the signed-in routes and nothing else', async () => {
    const { cookie } = await signIn(app, issuer);
    const token = await appToken(app, cookie);
    const wrong: [string, number][] = [];
    for (const route of registeredRoutes(app)) {
      if (SIGNED_IN.has(route) || route === 'GET /api/health') continue;
      const [method, path] = filled(route);
      const status = (await bearerRequest(app, method, path, token)).status;
      if (status !== 403) wrong.push([route, status]);
    }
    expect(wrong).toEqual([]);
    for (const route of [...PUBLIC_ROUTES, ...COOKIE_ONLY_ROUTES]) {
      if (route === 'GET /api/health') continue;
      const [method, path] = filled(route);
      expect([route, (await bearerRequest(app, method, path, token)).status]).toEqual([route, 403]);
    }
    await bearerRequest(app, 'get', '/chats/abc', token).expect(403);
  });

  it('is refused off the public address, malformed, expired, idle or revoked', async () => {
    const { cookie } = await signIn(app, issuer);
    const token = await appToken(app, cookie);
    await bearerRequest(app, 'get', '/api/hosted/me', token).set('Host', 'evil.test').expect(403);
    await bearerRequest(app, 'get', '/api/hosted/me', `${token.slice(1)}!`).expect(401);
    await bearerRequest(app, 'get', '/api/hosted/me', token)
      .set('Authorization', `Basic ${token}`)
      .expect(401);
    const withCookie = await bearerRequest(app, 'get', '/api/hosted/me', 'x'.repeat(43)).set(
      'Cookie',
      cookie,
    );
    expect(withCookie.status).toBe(401);

    await t.db.query(`UPDATE hosted_app_tokens SET expires_at = now() - interval '1 second'`);
    await bearerRequest(app, 'get', '/api/hosted/me', token).expect(401);

    const idle = await appToken(app, cookie);
    await t.db.query(`UPDATE hosted_app_tokens SET last_seen_at = now() - interval '31 days'`);
    await bearerRequest(app, 'get', '/api/hosted/me', idle).expect(401);

    const revoked = await appToken(app, cookie);
    await bearerRequest(app, 'post', '/api/hosted/app/sign-out', revoked).expect(204);
    await bearerRequest(app, 'get', '/api/hosted/me', revoked).expect(401);
    await hostedRequest(app, 'get', '/api/hosted/me', cookie).expect(200);
  });

  it('ends when the person leaves the email list, by request or by the sweep', async () => {
    const { cookie } = await signIn(app, issuer);
    const token = await appToken(app, cookie);
    const narrowed = { ...SETTINGS, allowedEmails: ['@other.org'] };
    const later = createHostedApp(t, issuer, { settings: narrowed });
    await bearerRequest(later, 'get', '/api/hosted/me', token).expect(401);
    expect((await t.db.query(`SELECT 1 FROM hosted_app_tokens`)).rowCount).toBe(0);

    const again = await appToken(app, (await signIn(app, issuer)).cookie);
    await sweepHostedSessions(t.db, t.workspaceId, narrowed);
    await bearerRequest(app, 'get', '/api/hosted/me', again).expect(401);
  });

  it('follows the same ownership rules as a browser session', async () => {
    const owner = await signIn(app, issuer);
    const chat = await createConversation(t.db, t.workspaceId, randomUUID());
    await sendDo(t, chat.id, 'Work');
    await t.db.query(
      `INSERT INTO hosted_chat_owners (conversation_id, user_id)
       SELECT $1, id FROM hosted_users WHERE email = 'member@example.com'`,
      [chat.id],
    );
    const other = await signIn(app, issuer, 'other@example.com');
    const otherToken = await appToken(app, other.cookie);
    const ownerToken = await appToken(app, owner.cookie);
    const stop = `/api/spark-run/chats/${chat.id}/stop`;
    await bearerRequest(app, 'get', `/api/spark-run/chats/${chat.id}/view`, otherToken).expect(200);
    await bearerRequest(app, 'post', stop, otherToken).expect(403);
    await bearerRequest(app, 'post', stop, ownerToken).expect(200);
    await bearerRequest(app, 'post', `/api/spark-run/chats/${ID}/stop`, ownerToken).expect(404);
  });
});
