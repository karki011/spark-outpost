import { constants, createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';

export const ISSUER = 'https://issuer.test';
export const CLIENT_ID = 'spark-test-client';
export const CLIENT_SECRET = 'spark-test-secret';

type Alg = 'RS256' | 'ES256' | 'PS256';

interface IssuerKey {
  kid: string;
  alg: Alg;
  privateKey: KeyObject;
  publicJwk: Record<string, unknown>;
}

export interface TokenRequest {
  form: URLSearchParams;
  authorization: string | null;
}

function newKey(kid: string, alg: Alg): IssuerKey {
  const pair =
    alg === 'ES256'
      ? generateKeyPairSync('ec', { namedCurve: 'P-256' })
      : generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    kid,
    alg,
    privateKey: pair.privateKey,
    publicJwk: { ...pair.publicKey.export({ format: 'jwk' }), kid, use: 'sig' },
  };
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function signJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  key: IssuerKey,
): string {
  const signed = `${encode(header)}.${encode(payload)}`;
  const options =
    key.alg === 'ES256'
      ? { key: key.privateKey, dsaEncoding: 'ieee-p1363' as const }
      : key.alg === 'PS256'
        ? { key: key.privateKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }
        : key.privateKey;
  const signature = sign('sha256', Buffer.from(signed), options);
  return `${signed}.${signature.toString('base64url')}`;
}

export function fakeIssuer(options: { issuer?: string } = {}) {
  const issuer = options.issuer ?? ISSUER;
  const keys: IssuerKey[] = [newKey('rsa-1', 'RS256')];
  const tokenRequests: TokenRequest[] = [];
  const jwksFetches: number[] = [];
  const codes = new Map<string, string>();
  let nextIdToken: ((request: TokenRequest) => string) | null = null;

  const claims = (nonce: string, extra: Record<string, unknown> = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return {
      iss: issuer,
      sub: 'user-1',
      aud: CLIENT_ID,
      iat: now,
      exp: now + 300,
      nonce,
      email: 'member@example.com',
      email_verified: true,
      name: 'Test Member',
      ...extra,
    };
  };

  const idToken = (nonce: string, extra: Record<string, unknown> = {}, key = keys[0]!) =>
    signJwt({ alg: key.alg, kid: key.kid, typ: 'JWT' }, claims(nonce, extra), key);

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== new URL(issuer).origin) throw new Error(`No network in tests: ${url}`);
    if (url.pathname.endsWith('/.well-known/openid-configuration')) {
      return json({
        issuer,
        authorization_endpoint: `${url.origin}/authorize`,
        token_endpoint: `${url.origin}/token`,
        jwks_uri: `${url.origin}/jwks`,
      });
    }
    if (url.pathname === '/jwks') {
      jwksFetches.push(Date.now());
      return json({ keys: keys.map((key) => key.publicJwk) });
    }
    if (url.pathname === '/token' && init?.method === 'POST') {
      const form = new URLSearchParams(String(init.body));
      const headers = new Headers(init.headers);
      const request = { form, authorization: headers.get('authorization') };
      tokenRequests.push(request);
      const nonce = codes.get(form.get('code') ?? '');
      if (!nonce) return json({ error: 'invalid_grant' }, 400);
      const token = nextIdToken ? nextIdToken(request) : idToken(nonce);
      return json({ id_token: token, access_token: 'unused', token_type: 'Bearer' });
    }
    return json({ error: 'not_found' }, 404);
  }) as typeof fetch;

  return {
    issuer,
    fetch: fetchImpl,
    keys,
    tokenRequests,
    jwksFetches,
    idToken,
    claims,
    addKey(kid: string, alg: Alg) {
      const key = newKey(kid, alg);
      keys.push(key);
      return key;
    },
    answerWith(build: ((request: TokenRequest) => string) | null) {
      nextIdToken = build;
    },
    authorize(authorizationUrl: string): { code: string; state: string; nonce: string } {
      const url = new URL(authorizationUrl);
      const nonce = url.searchParams.get('nonce') ?? '';
      const state = url.searchParams.get('state') ?? '';
      const code = `code-${codes.size + 1}`;
      codes.set(code, nonce);
      return { code, state, nonce };
    },
    nonceForCode(code: string): string {
      return codes.get(code) ?? '';
    },
    codeChallengeMatches(request: TokenRequest, challenge: string): boolean {
      const verifier = request.form.get('code_verifier') ?? '';
      return createHash('sha256').update(verifier).digest('base64url') === challenge;
    },
  };
}

export type FakeIssuer = ReturnType<typeof fakeIssuer>;
