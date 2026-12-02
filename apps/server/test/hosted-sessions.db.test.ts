import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/api/app.ts';
import { sweepHostedSessions } from '../src/hosted/session-roles.ts';
import { appRequest, LOCAL_HEADERS, testAppOptions } from './app-support.ts';
import { fakeIssuer, type FakeIssuer } from './fake-oidc-issuer.ts';
import type { HostedSettings } from '../src/hosted/settings.ts';
import { createHostedApp, hostedRequest, signIn, type HostedApp } from './hosted-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const PAGE = '<!doctype html><html><head><title>Spark</title></head><body></body></html>';
const MARKER = '<meta name="spark-deployment" content="hosted" />';

let t: TestDb;
let issuer: FakeIssuer;
let app: HostedApp;
let webRoot: string;

beforeEach(async () => {
  t = await createTestDb();
  issuer = fakeIssuer();
  webRoot = await mkdtemp(join(tmpdir(), 'spark-hosted-web-'));
  await mkdir(join(webRoot, 'assets'));
  await writeFile(join(webRoot, 'index.html'), PAGE);
  await writeFile(join(webRoot, 'assets', 'app.js'), 'export {};');
  app = createHostedApp(t, issuer, { webRoot });
});

afterEach(async () => {
  await rm(webRoot, { recursive: true, force: true });
  await t.cleanup();
});

function restartWith(settings: Partial<HostedSettings>): HostedApp {
  return createHostedApp(t, issuer, { settings, webRoot });
}

async function sessionCount(): Promise<number> {
  return (await t.db.query(`SELECT 1 FROM hosted_sessions`)).rowCount ?? 0;
}

describe('a session after the email lists change', () => {
  it('ends when its email is no longer allowed, and its rows go', async () => {
    const { cookie } = await signIn(app, issuer, 'member@example.com');
    const later = restartWith({ allowedEmails: ['@other.org'] });
    await hostedRequest(later, 'get', '/api/spark-run/runs', cookie).expect(401);
    expect(await sessionCount()).toBe(0);
    const page = await hostedRequest(later, 'get', '/', cookie).expect(302);
    expect(page.headers.location).toBe('/api/hosted/sign-in');
  });

  it('ends for an admin dropped from the admin list who is not otherwise allowed', async () => {
    const withAdmin = restartWith({ adminEmails: ['admin@other.org'] });
    const fresh = await signIn(withAdmin, issuer, 'admin@other.org');
    await hostedRequest(withAdmin, 'get', '/api/hosted/me', fresh.cookie).expect(200);
    const without = restartWith({ adminEmails: ['admin@example.com'] });
    await hostedRequest(without, 'get', '/api/hosted/me', fresh.cookie).expect(401);
  });

  it('changes the role without a new sign-in', async () => {
    const { cookie } = await signIn(app, issuer, 'member@example.com');
    const promoted = restartWith({ adminEmails: ['admin@example.com', 'member@example.com'] });
    const me = await hostedRequest(promoted, 'get', '/api/hosted/me', cookie).expect(200);
    expect(me.body.role).toBe('admin');
    const stored = await t.db.query<{ role: string }>(`SELECT role FROM hosted_users`);
    expect(stored.rows).toEqual([{ role: 'admin' }]);
    const back = await hostedRequest(app, 'get', '/api/hosted/me', cookie).expect(200);
    expect(back.body.role).toBe('member');
  });

  it('is swept at start for people no longer allowed', async () => {
    await signIn(app, issuer, 'member@example.com');
    await signIn(app, issuer, 'admin@example.com');
    await sweepHostedSessions(t.db, t.workspaceId, {
      adminEmails: ['admin@example.com'],
      allowedEmails: [],
    });
    const left = await t.db.query<{ email: string }>(
      `SELECT u.email FROM hosted_sessions s JOIN hosted_users u ON u.id = s.user_id`,
    );
    expect(left.rows).toEqual([{ email: 'admin@example.com' }]);
  });
});

describe('the web app on a hosted Spark', () => {
  it('serves the marked page and its files to a signed-in person', async () => {
    const { cookie } = await signIn(app, issuer);
    for (const path of ['/', '/chats/abc', '/index.html']) {
      const page = await hostedRequest(app, 'get', path, cookie).expect(200);
      expect(page.headers['content-type']).toMatch(/text\/html/);
      expect(page.headers['cache-control']).toBe('no-store');
      expect(page.headers['content-security-policy']).toBeTruthy();
      expect(page.text).toContain(MARKER);
    }
    const script = await hostedRequest(app, 'get', '/assets/app.js', cookie).expect(200);
    expect(script.text).toBe('export {};');
  });

  it('sends a signed-out page or file request to sign-in', async () => {
    for (const path of ['/', '/index.html', '/assets/app.js']) {
      const answer = await hostedRequest(app, 'get', path).expect(302);
      expect(answer.headers.location).toBe('/api/hosted/sign-in');
    }
  });

  it('still refuses the local app’s routes to a signed-in person', async () => {
    const { cookie } = await signIn(app, issuer);
    await hostedRequest(app, 'get', '/api/conversations', cookie).expect(403);
    await hostedRequest(app, 'get', '/api/projects', cookie).expect(403);
    await hostedRequest(app, 'get', '/api/events', cookie).expect(403);
    await hostedRequest(app, 'post', '/index.html', cookie).expect(403);
  });

  it('leaves the local page unmarked', async () => {
    const local = createApp({ ...testAppOptions(t), webRoot });
    const page = await appRequest(local, 'get', '/').set(LOCAL_HEADERS).expect(200);
    expect(page.text).not.toContain('spark-deployment');
  });
});

describe('an ID token without email_verified', () => {
  async function signInWithoutVerified(target: HostedApp) {
    issuer.answerWith(({ form }) =>
      issuer.idToken(issuer.nonceForCode(form.get('code') ?? ''), { email_verified: undefined }),
    );
    const started = await hostedRequest(target, 'get', '/api/hosted/sign-in').expect(302);
    const browser = [started.headers['set-cookie']].flat()[0]!.split(';')[0]!;
    const { code, state } = issuer.authorize(started.headers.location as string);
    const back = await hostedRequest(
      target,
      'get',
      `/api/hosted/callback?code=${code}&state=${state}`,
    ).set('Cookie', browser);
    return back.status;
  }

  it('is turned away by default', async () => {
    expect(await signInWithoutVerified(app)).toBe(403);
    expect(await sessionCount()).toBe(0);
  });

  it('signs in when the deployment allows a missing claim', async () => {
    const lenient = restartWith({ allowMissingEmailVerified: true });
    expect(await signInWithoutVerified(lenient)).toBe(302);
    expect(await sessionCount()).toBe(1);
  });
});
