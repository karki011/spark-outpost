import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_TOKEN_HEADER } from '@spark-outpost/contracts';
import { COOKIE_ONLY_ROUTES, PUBLIC_ROUTES, SIGNED_IN_ROUTES } from '../src/hosted/access.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { sendDo } from './approval-support.ts';
import { API_TOKEN, createTestApp, localClient } from './app-support.ts';
import { fakeIssuer, type FakeIssuer } from './fake-oidc-issuer.ts';
import {
  PUBLIC_HOST,
  createHostedApp,
  hostedRequest,
  signIn,
  type HostedApp,
  type HostedMethod,
} from './hosted-support.ts';
import { registeredRoutes } from './remote-routes-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const ID = '0198c0de-0000-7000-8000-000000000001';
const WEB_APP_ROUTE = 'GET /{*path}';
const PUBLIC = new Set<string>(PUBLIC_ROUTES);
const SIGNED_IN = new Set<string>([...SIGNED_IN_ROUTES, ...COOKIE_ONLY_ROUTES]);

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

function concrete(route: string): [HostedMethod, string] {
  const [method, path] = route.split(' ') as [string, string];
  const filled = path.replace(/:[A-Za-z]+/g, ID).replace('{*path}', 'index.html');
  return [method.toLowerCase() as HostedMethod, filled];
}

function everyRoute(): string[] {
  return [...registeredRoutes(app), WEB_APP_ROUTE];
}

describe('hosted mode without a session', () => {
  it('refuses every registered route except health and sign-in', async () => {
    const answers: [string, number][] = [];
    for (const route of everyRoute()) {
      if (PUBLIC.has(route)) continue;
      const [method, path] = concrete(route);
      const response = await hostedRequest(app, method, path);
      answers.push([route, response.status]);
      if (method === 'get') {
        const head = await hostedRequest(app, 'head', path);
        answers.push([`HEAD ${path}`, head.status]);
      }
    }
    const pages = new Set([WEB_APP_ROUTE, 'HEAD /index.html']);
    const wrong = answers.filter(([route, status]) => status !== (pages.has(route) ? 302 : 401));
    expect(answers.length).toBeGreaterThan(400);
    expect(wrong).toEqual([]);
  });

  it('sends a page request to sign-in and refuses odd spellings of a route', async () => {
    const page = await hostedRequest(app, 'get', '/chats/abc').expect(302);
    expect(page.headers.location).toBe('/api/hosted/sign-in');
    await hostedRequest(app, 'get', '/API/Spark-Run/Runs/').expect(401);
    await hostedRequest(app, 'get', '/api/spark-run/runs?x=1').expect(401);
  });

  it('answers health on any host, and nothing else off the public address', async () => {
    await hostedRequest(app, 'get', '/api/health').set('Host', '10.0.0.5:4318').expect(200);
    const off = await hostedRequest(app, 'get', '/api/spark-run/runs').set('Host', 'evil.test');
    expect(off.status).toBe(403);
  });

  it('gives the launch token no power', async () => {
    await hostedRequest(app, 'get', '/api/conversations')
      .set(API_TOKEN_HEADER, API_TOKEN)
      .expect(401);
    await hostedRequest(app, 'get', '/api/conversations')
      .set('Host', '127.0.0.1:4318')
      .set(API_TOKEN_HEADER, API_TOKEN)
      .expect(403);
  });
});

describe('signing in', () => {
  it('signs a member in with PKCE and keeps only a hash of the session', async () => {
    const { token, cookie } = await signIn(app, issuer);
    const request = issuer.tokenRequests[0]!;
    expect(request.form.get('redirect_uri')).toBe(`https://${PUBLIC_HOST}/api/hosted/callback`);
    const me = await hostedRequest(app, 'get', '/api/hosted/me', cookie).expect(200);
    expect(me.body).toEqual({
      email: 'member@example.com',
      name: 'Test Member',
      role: 'member',
      sparkName: 'Team Spark',
    });
    const stored = await t.db.query(`SELECT token_hash FROM hosted_sessions`);
    expect(stored.rows).toHaveLength(1);
    expect(JSON.stringify(stored.rows)).not.toContain(token);
  });

  it('says so when the identity provider cannot be reached', async () => {
    const offline = createHostedApp(t, fakeIssuer({ issuer: 'https://other-issuer.test' }));
    await hostedRequest(offline, 'get', '/api/hosted/sign-in').expect(502);
  });

  it('makes a listed admin admin', async () => {
    const { cookie } = await signIn(app, issuer, 'admin@example.com');
    const me = await hostedRequest(app, 'get', '/api/hosted/me', cookie).expect(200);
    expect(me.body.role).toBe('admin');
  });

  it('turns away an account that is not allowed, and keeps no row for it', async () => {
    issuer.answerWith(({ form }) =>
      issuer.idToken(issuer.nonceForCode(form.get('code') ?? ''), { email: 'x@other.org' }),
    );
    const started = await hostedRequest(app, 'get', '/api/hosted/sign-in').expect(302);
    const browser = [started.headers['set-cookie']].flat()[0]!.split(';')[0]!;
    const { code, state } = issuer.authorize(started.headers.location as string);
    await hostedRequest(app, 'get', `/api/hosted/callback?code=${code}&state=${state}`)
      .set('Cookie', browser)
      .expect(403);
    expect((await t.db.query(`SELECT 1 FROM hosted_users`)).rowCount).toBe(0);
    expect((await t.db.query(`SELECT 1 FROM hosted_sessions`)).rowCount).toBe(0);
  });

  it('refuses a callback from a browser that did not start the sign-in', async () => {
    const started = await hostedRequest(app, 'get', '/api/hosted/sign-in').expect(302);
    const browser = [started.headers['set-cookie']].flat()[0]!.split(';')[0]!;
    const { code, state } = issuer.authorize(started.headers.location as string);
    const path = `/api/hosted/callback?code=${code}&state=${state}`;
    await hostedRequest(app, 'get', path).expect(400);
    const other = await hostedRequest(app, 'get', '/api/hosted/sign-in').expect(302);
    const otherBrowser = [other.headers['set-cookie']].flat()[0]!.split(';')[0]!;
    await hostedRequest(app, 'get', path).set('Cookie', otherBrowser).expect(400);
    const [name, attempt] = browser.split('=') as [string, string];
    await hostedRequest(app, 'get', path)
      .set('Cookie', `${name}=abc${attempt.slice(3)}`)
      .expect(400);
    expect(issuer.tokenRequests).toHaveLength(0);
  });

  it('refuses a token whose nonce belongs to another sign-in', async () => {
    issuer.answerWith(() => issuer.idToken('someone-elses-nonce'));
    const started = await hostedRequest(app, 'get', '/api/hosted/sign-in').expect(302);
    const browser = [started.headers['set-cookie']].flat()[0]!.split(';')[0]!;
    const { code, state } = issuer.authorize(started.headers.location as string);
    await hostedRequest(app, 'get', `/api/hosted/callback?code=${code}&state=${state}`)
      .set('Cookie', browser)
      .expect(502);
    expect((await t.db.query(`SELECT 1 FROM hosted_sessions`)).rowCount).toBe(0);
  });
});

describe('a signed-in person', () => {
  it('reaches the Spark Run routes and nothing else, member or admin', async () => {
    for (const email of ['member@example.com', 'admin@example.com']) {
      const { cookie } = await signIn(app, issuer, email);
      await hostedRequest(app, 'get', '/api/spark-run/runs', cookie).expect(200);
      await hostedRequest(app, 'get', '/api/spark-run/summary', cookie).expect(200);
      const wrong: [string, number][] = [];
      for (const route of registeredRoutes(app)) {
        if (PUBLIC.has(route) || SIGNED_IN.has(route)) continue;
        const [method, path] = concrete(route);
        const status = await hostedRequest(app, method, path, cookie).then(
          (response) => response.status,
          (error: Error) => {
            throw new Error(`${route}: ${error.message}`);
          },
        );
        if (status !== 403) wrong.push([route, status]);
      }
      expect([email, wrong]).toEqual([email, []]);
    }
  });

  it('is refused a write from another origin', async () => {
    const { cookie } = await signIn(app, issuer);
    await hostedRequest(app, 'post', '/api/spark-run/work-items', cookie)
      .set('Origin', 'https://evil.test')
      .send({})
      .expect(403);
  });

  it('is signed out by sign-out, by expiry and by idling', async () => {
    const first = await signIn(app, issuer);
    await hostedRequest(app, 'post', '/api/hosted/sign-out', first.cookie).send({}).expect(204);
    await hostedRequest(app, 'get', '/api/spark-run/runs', first.cookie).expect(401);

    const second = await signIn(app, issuer);
    await t.db.query(`UPDATE hosted_sessions SET expires_at = now() - interval '1 second'`);
    await hostedRequest(app, 'get', '/api/spark-run/runs', second.cookie).expect(401);

    const third = await signIn(app, issuer);
    await t.db.query(`UPDATE hosted_sessions SET last_seen_at = now() - interval '9 hours'`);
    await hostedRequest(app, 'get', '/api/spark-run/runs', third.cookie).expect(401);
  });
});

describe('a hosted run', () => {
  it('is read by anyone signed in and changed only by its starter or an admin', async () => {
    const owner = await signIn(app, issuer);
    const chat = await createConversation(t.db, t.workspaceId, randomUUID());
    await sendDo(t, chat.id, 'Work');
    await t.db.query(
      `INSERT INTO hosted_chat_owners (conversation_id, user_id)
       SELECT $1, id FROM hosted_users WHERE email = 'member@example.com'`,
      [chat.id],
    );
    const view = `/api/spark-run/chats/${chat.id}/view`;
    const stop = `/api/spark-run/chats/${chat.id}/stop`;
    await hostedRequest(app, 'get', view).expect(401);
    await hostedRequest(app, 'post', stop).expect(401);
    const other = await signIn(app, issuer, 'other@example.com');
    await hostedRequest(app, 'get', view, other.cookie).expect(200);
    await hostedRequest(app, 'post', stop, other.cookie).expect(403);
    await hostedRequest(app, 'post', stop, owner.cookie).expect(200);
    const admin = await signIn(app, issuer, 'admin@example.com');
    await hostedRequest(app, 'get', view, admin.cookie).expect(200);
    await hostedRequest(app, 'get', `/api/spark-run/chats/${ID}/view`, admin.cookie).expect(404);
    await hostedRequest(app, 'post', `/api/spark-run/chats/${ID}/stop`, admin.cookie).expect(404);
  });
});

describe('local mode', () => {
  it('has no hosted routes', async () => {
    const local = createTestApp(t);
    const answer = await localClient(local).get('/api/hosted/me').expect(404);
    expect(answer.body).toEqual({ error: 'Not found.' });
    await localClient(local).get('/api/hosted/sign-in').expect(404);
  });
});
