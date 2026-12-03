import { constants, createPublicKey, verify, type JsonWebKey, type KeyObject } from 'node:crypto';
import { z } from 'zod';

export class IdTokenError extends Error {}

const SEGMENT = /^[A-Za-z0-9_-]+$/;
const CLOCK_SKEW_SECONDS = 60;
const MAX_TOKEN_LENGTH = 16_384;

const ALGORITHMS = {
  RS256: { kty: 'RSA', crv: undefined },
  PS256: { kty: 'RSA', crv: undefined },
  ES256: { kty: 'EC', crv: 'P-256' },
} as const;

type Algorithm = keyof typeof ALGORITHMS;

const headerSchema = z.object({
  alg: z.enum(Object.keys(ALGORITHMS) as [Algorithm, ...Algorithm[]]),
  kid: z.string().min(1).max(512).optional(),
  crit: z.never().optional(),
});

export const jwkSchema = z
  .object({
    kty: z.string(),
    kid: z.string().optional(),
    use: z.string().optional(),
    alg: z.string().optional(),
    crv: z.string().optional(),
  })
  .loose();

export type Jwk = z.infer<typeof jwkSchema>;

const claimsSchema = z.object({
  iss: z.string().min(1),
  sub: z.string().min(1).max(255),
  aud: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
  azp: z.string().optional(),
  exp: z.number(),
  iat: z.number(),
  nonce: z.string().min(1),
  email: z.string().max(320).optional(),
  email_verified: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
  name: z.string().optional(),
});

export interface IdTokenClaims {
  subject: string;
  email: string | null;
  emailVerified: boolean | null;
  name: string | null;
}

export interface IdTokenExpectations {
  issuer: string;
  clientId: string;
  nonce: string;
  nowSeconds: number;
}

interface ParsedToken {
  header: z.infer<typeof headerSchema>;
  payload: unknown;
  signed: Buffer;
  signature: Buffer;
}

function decodeJson(segment: string): unknown {
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    throw new IdTokenError('The ID token is not readable.');
  }
}

export function parseIdToken(token: string): ParsedToken {
  const parts = token.split('.');
  if (token.length > MAX_TOKEN_LENGTH || parts.length !== 3) {
    throw new IdTokenError('The ID token is not a signed JWT.');
  }
  const [head, body, signature] = parts as [string, string, string];
  if (![head, body, signature].every((part) => SEGMENT.test(part))) {
    throw new IdTokenError('The ID token is not a signed JWT.');
  }
  const header = headerSchema.safeParse(decodeJson(head));
  if (!header.success) throw new IdTokenError('The ID token uses an algorithm Spark refuses.');
  return {
    header: header.data,
    payload: decodeJson(body),
    signed: Buffer.from(`${head}.${body}`),
    signature: Buffer.from(signature, 'base64url'),
  };
}

function suits(jwk: Jwk, alg: Algorithm): boolean {
  const wanted = ALGORITHMS[alg];
  if (jwk.kty !== wanted.kty) return false;
  if (wanted.crv && jwk.crv !== wanted.crv) return false;
  if (jwk.use !== undefined && jwk.use !== 'sig') return false;
  return jwk.alg === undefined || jwk.alg === alg;
}

export function keyFor(header: ParsedToken['header'], keys: readonly Jwk[]): Jwk | null {
  const usable = keys.filter((jwk) => suits(jwk, header.alg));
  if (header.kid !== undefined) return usable.find((jwk) => jwk.kid === header.kid) ?? null;
  return usable.length === 1 ? usable[0]! : null;
}

function publicKey(jwk: Jwk): KeyObject {
  try {
    const key = createPublicKey({ key: jwk as JsonWebKey, format: 'jwk' });
    if (key.type !== 'public') throw new Error('not public');
    return key;
  } catch {
    throw new IdTokenError('The issuer’s signing key is not usable.');
  }
}

function signatureHolds(token: ParsedToken, jwk: Jwk): boolean {
  const key = publicKey(jwk);
  switch (token.header.alg) {
    case 'RS256':
      return verify('sha256', token.signed, key, token.signature);
    case 'PS256':
      return verify(
        'sha256',
        token.signed,
        { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 },
        token.signature,
      );
    case 'ES256':
      return verify('sha256', token.signed, { key, dsaEncoding: 'ieee-p1363' }, token.signature);
  }
}

function claimsOf(payload: unknown, expected: IdTokenExpectations): IdTokenClaims {
  const parsed = claimsSchema.safeParse(payload);
  if (!parsed.success) throw new IdTokenError('The ID token is missing required claims.');
  const claims = parsed.data;
  if (claims.iss !== expected.issuer)
    throw new IdTokenError('The ID token is from another issuer.');
  const audiences = [claims.aud].flat();
  if (!audiences.includes(expected.clientId)) {
    throw new IdTokenError('The ID token is for another client.');
  }
  const needsAzp = audiences.length > 1 || claims.azp !== undefined;
  if (needsAzp && claims.azp !== expected.clientId) {
    throw new IdTokenError('The ID token is for another client.');
  }
  if (claims.exp <= expected.nowSeconds - CLOCK_SKEW_SECONDS) {
    throw new IdTokenError('The ID token has expired.');
  }
  if (claims.iat > expected.nowSeconds + CLOCK_SKEW_SECONDS) {
    throw new IdTokenError('The ID token was issued in the future.');
  }
  if (claims.nonce !== expected.nonce) throw new IdTokenError('The ID token nonce does not match.');
  const email = z.email().safeParse(claims.email?.trim().toLowerCase()).data ?? null;
  return {
    subject: claims.sub,
    email,
    emailVerified:
      claims.email_verified === undefined
        ? null
        : claims.email_verified === true || claims.email_verified === 'true',
    name: claims.name?.trim().slice(0, 200) || null,
  };
}

export function verifyIdToken(
  token: ParsedToken,
  jwk: Jwk,
  expected: IdTokenExpectations,
): IdTokenClaims {
  if (!signatureHolds(token, jwk)) throw new IdTokenError('The ID token signature is wrong.');
  return claimsOf(token.payload, expected);
}
