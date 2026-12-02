import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { oidcClient } from '../src/hosted/oidc-client.ts';
import {
  CLIENT_ID,
  CLIENT_SECRET,
  fakeIssuer,
  signJwt,
  type FakeIssuer,
} from './fake-oidc-issuer.ts';

const REDIRECT = 'https://spark.example.com/api/hosted/callback';
const CHALLENGE = 'challenge-value';

function clientFor(issuer: FakeIssuer, secret: string | null = CLIENT_SECRET) {
  return oidcClient({
    issuer: issuer.issuer,
    clientId: CLIENT_ID,
    clientSecret: secret,
    redirectUri: REDIRECT,
    fetch: issuer.fetch,
  });
}

async function started(issuer: FakeIssuer, secret: string | null = CLIENT_SECRET) {
  const client = clientFor(issuer, secret);
  const url = await client.authorizationUrl({
    state: 'state-value',
    nonce: 'nonce-value',
    codeChallenge: CHALLENGE,
  });
  return { client, url: new URL(url), ...issuer.authorize(url) };
}

function unsigned(header: object, payload: object): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part(header)}.${part(payload)}.c2ln`;
}

describe('authorization request', () => {
  it('asks for a code with PKCE, state and nonce', async () => {
    const { url } = await started(fakeIssuer());
    expect(url.origin + url.pathname).toBe('https://issuer.test/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT,
      scope: 'openid email profile',
      state: 'state-value',
      nonce: 'nonce-value',
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
    });
  });

  it('refuses a discovery document that names another issuer', async () => {
    const issuer = fakeIssuer();
    const client = oidcClient({
      issuer: 'https://issuer.test/other',
      clientId: CLIENT_ID,
      clientSecret: null,
      redirectUri: REDIRECT,
      fetch: issuer.fetch,
    });
    await expect(
      client.authorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' }),
    ).rejects.toThrow('another issuer');
  });
});

describe('ID token checks', () => {
  it('accepts a good RS256 token and sends the verifier with basic client auth', async () => {
    const issuer = fakeIssuer();
    const { client, code } = await started(issuer);
    const claims = await client.signIn(code, 'verifier-value', 'nonce-value');
    expect(claims).toEqual({
      subject: 'user-1',
      email: 'member@example.com',
      emailVerified: true,
      name: 'Test Member',
    });
    const request = issuer.tokenRequests[0]!;
    expect(request.form.get('code_verifier')).toBe('verifier-value');
    expect(request.form.get('redirect_uri')).toBe(REDIRECT);
    expect(request.form.get('client_secret')).toBeNull();
    expect(request.authorization).toBe(
      `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`,
    );
  });

  it('sends only the client id for a public client', async () => {
    const issuer = fakeIssuer();
    const { client, code } = await started(issuer, null);
    await client.signIn(code, 'verifier-value', 'nonce-value');
    expect(issuer.tokenRequests[0]!.authorization).toBeNull();
    expect(issuer.tokenRequests[0]!.form.get('client_id')).toBe(CLIENT_ID);
  });

  it('accepts ES256 and PS256 keys, fetching the new key once', async () => {
    const issuer = fakeIssuer();
    const { client, code } = await started(issuer);
    await client.signIn(code, 'v', 'nonce-value');
    expect(issuer.jwksFetches).toHaveLength(1);
    for (const [kid, alg] of [
      ['ec-1', 'ES256'],
      ['ps-1', 'PS256'],
    ] as const) {
      const key = issuer.addKey(kid, alg);
      issuer.answerWith(() => issuer.idToken('nonce-value', {}, key));
      const next = await started(issuer);
      await expect(client.signIn(next.code, 'v', 'nonce-value')).resolves.toMatchObject({
        subject: 'user-1',
      });
    }
    expect(issuer.jwksFetches).toHaveLength(3);
  });

  const refusals: [string, (issuer: FakeIssuer) => string, string][] = [
    [
      'another issuer',
      (i) => i.idToken('nonce-value', { iss: 'https://evil.test' }),
      'another issuer',
    ],
    ['another audience', (i) => i.idToken('nonce-value', { aud: 'other' }), 'another client'],
    [
      'several audiences without azp',
      (i) => i.idToken('nonce-value', { aud: [CLIENT_ID, 'other'] }),
      'another client',
    ],
    ['a foreign azp', (i) => i.idToken('nonce-value', { azp: 'other' }), 'another client'],
    [
      'an expired token',
      (i) => i.idToken('nonce-value', { exp: Math.floor(Date.now() / 1000) - 120 }),
      'expired',
    ],
    [
      'a token from the future',
      (i) => i.idToken('nonce-value', { iat: Math.floor(Date.now() / 1000) + 600 }),
      'future',
    ],
    ['another nonce', (i) => i.idToken('replayed'), 'nonce'],
    ['a missing subject', (i) => i.idToken('nonce-value', { sub: undefined }), 'claims'],
    ['alg none', (i) => unsigned({ alg: 'none' }, i.claims('nonce-value')), 'algorithm'],
    [
      'HS256 signed with the client secret',
      (i) => {
        const head = Buffer.from(JSON.stringify({ alg: 'HS256', kid: 'rsa-1' })).toString(
          'base64url',
        );
        const body = Buffer.from(JSON.stringify(i.claims('nonce-value'))).toString('base64url');
        const mac = createHmac('sha256', CLIENT_SECRET).update(`${head}.${body}`).digest();
        return `${head}.${body}.${mac.toString('base64url')}`;
      },
      'algorithm',
    ],
    [
      'a tampered payload',
      (i) => {
        const [head, , signature] = i.idToken('nonce-value').split('.');
        const body = Buffer.from(
          JSON.stringify(i.claims('nonce-value', { sub: 'admin' })),
        ).toString('base64url');
        return `${head}.${body}.${signature}`;
      },
      'signature',
    ],
    [
      'an RSA key claimed as ES256',
      (i) => signJwt({ alg: 'ES256', kid: 'rsa-1' }, i.claims('nonce-value'), i.keys[0]!),
      'unknown key',
    ],
    [
      'an unknown key id',
      (i) => signJwt({ alg: 'RS256', kid: 'nope' }, i.claims('nonce-value'), i.keys[0]!),
      'unknown key',
    ],
    [
      'a critical header',
      (i) =>
        signJwt({ alg: 'RS256', kid: 'rsa-1', crit: ['exp'] }, i.claims('nonce-value'), i.keys[0]!),
      'algorithm',
    ],
    ['a token that is not a JWT', () => 'not-a-token', 'signed JWT'],
  ];

  it.each(refusals)('refuses %s', async (_name, build, message) => {
    const issuer = fakeIssuer();
    issuer.answerWith(() => build(issuer));
    const { client, code } = await started(issuer);
    await expect(client.signIn(code, 'v', 'nonce-value')).rejects.toThrow(message);
  });

  it('reports an issuer that refuses the code without its answer', async () => {
    const issuer = fakeIssuer();
    const client = clientFor(issuer);
    await expect(client.signIn('unknown-code', 'v', 'nonce-value')).rejects.toThrow(
      'issuer.test answered 400.',
    );
  });
});
