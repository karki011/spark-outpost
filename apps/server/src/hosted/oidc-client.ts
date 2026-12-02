import { z } from 'zod';
import {
  IdTokenError,
  jwkSchema,
  keyFor,
  parseIdToken,
  verifyIdToken,
  type IdTokenClaims,
  type Jwk,
} from './id-token.ts';

export class OidcError extends Error {}

const REQUEST_TIMEOUT_MS = 10_000;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

const endpoint = z.url().refine((value) => {
  const url = new URL(value);
  return (
    url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))
  );
});

const discoverySchema = z.object({
  issuer: z.string(),
  authorization_endpoint: endpoint,
  token_endpoint: endpoint,
  jwks_uri: endpoint,
  token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
});

type Discovery = z.infer<typeof discoverySchema>;

const jwksSchema = z.object({ keys: z.array(jwkSchema).max(100) });
const tokenSchema = z.object({ id_token: z.string().min(1) });

export interface OidcClientOptions {
  issuer: string;
  clientId: string;
  clientSecret: string | null;
  redirectUri: string;
  fetch: typeof fetch;
  now?: () => number;
}

export interface AuthorizationRequest {
  state: string;
  nonce: string;
  codeChallenge: string;
}

export interface OidcClient {
  authorizationUrl(request: AuthorizationRequest): Promise<string>;
  signIn(code: string, codeVerifier: string, nonce: string): Promise<IdTokenClaims>;
}

export const SIGN_IN_SCOPE = 'openid email profile';

function discoveryUrl(issuer: string): string {
  return `${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`;
}

function basicAuth(clientId: string, secret: string): string {
  const encoded = `${encodeURIComponent(clientId)}:${encodeURIComponent(secret)}`;
  return `Basic ${Buffer.from(encoded).toString('base64')}`;
}

export function oidcClient(options: OidcClientOptions): OidcClient {
  let discovery: Promise<Discovery> | null = null;
  let keys: readonly Jwk[] = [];
  const now = options.now ?? Date.now;

  const getJson = async (url: string, init?: RequestInit): Promise<unknown> => {
    let response: Response;
    try {
      response = await options.fetch(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new OidcError(`Could not reach ${new URL(url).host}.`);
    }
    if (!response.ok) {
      throw new OidcError(`${new URL(url).host} answered ${response.status}.`);
    }
    return response.json().catch(() => {
      throw new OidcError(`${new URL(url).host} did not answer with JSON.`);
    });
  };

  const discover = (): Promise<Discovery> => {
    discovery ??= getJson(discoveryUrl(options.issuer)).then((body) => {
      const parsed = discoverySchema.safeParse(body);
      if (!parsed.success) throw new OidcError('The issuer’s discovery document is malformed.');
      if (parsed.data.issuer !== options.issuer) {
        throw new OidcError('The discovery document names another issuer.');
      }
      return parsed.data;
    });
    return discovery.catch((error: unknown) => {
      discovery = null;
      throw error;
    });
  };

  const refreshKeys = async (): Promise<readonly Jwk[]> => {
    const parsed = jwksSchema.safeParse(await getJson((await discover()).jwks_uri));
    if (!parsed.success) throw new OidcError('The issuer’s signing keys are malformed.');
    keys = parsed.data.keys;
    return keys;
  };

  const exchange = async (code: string, codeVerifier: string): Promise<string> => {
    const config = await discover();
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: options.redirectUri,
      code_verifier: codeVerifier,
    });
    const headers: Record<string, string> = {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    };
    const methods = config.token_endpoint_auth_methods_supported ?? ['client_secret_basic'];
    const secret = options.clientSecret;
    if (
      secret &&
      !methods.includes('client_secret_basic') &&
      methods.includes('client_secret_post')
    ) {
      form.set('client_id', options.clientId);
      form.set('client_secret', secret);
    } else if (secret) {
      headers.authorization = basicAuth(options.clientId, secret);
    } else {
      form.set('client_id', options.clientId);
    }
    const body = await getJson(config.token_endpoint, { method: 'POST', headers, body: form });
    const parsed = tokenSchema.safeParse(body);
    if (!parsed.success) throw new OidcError('The issuer did not return an ID token.');
    return parsed.data.id_token;
  };

  return {
    async authorizationUrl(request) {
      const url = new URL((await discover()).authorization_endpoint);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('client_id', options.clientId);
      url.searchParams.set('redirect_uri', options.redirectUri);
      url.searchParams.set('scope', SIGN_IN_SCOPE);
      url.searchParams.set('state', request.state);
      url.searchParams.set('nonce', request.nonce);
      url.searchParams.set('code_challenge', request.codeChallenge);
      url.searchParams.set('code_challenge_method', 'S256');
      return url.toString();
    },

    async signIn(code, codeVerifier, nonce) {
      const token = parseIdToken(await exchange(code, codeVerifier));
      const jwk = keyFor(token.header, keys) ?? keyFor(token.header, await refreshKeys());
      if (!jwk) throw new IdTokenError('The ID token was signed with an unknown key.');
      return verifyIdToken(token, jwk, {
        issuer: options.issuer,
        clientId: options.clientId,
        nonce,
        nowSeconds: Math.floor(now() / 1000),
      });
    },
  };
}
