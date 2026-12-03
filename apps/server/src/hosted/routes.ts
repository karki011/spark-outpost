import { createHash, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { HostedMe } from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { newSecret, secretHash } from '../remote/session.ts';
import type { HostedAccess } from './access.ts';
import { appReturnCookie, appReturnPathOf, returnRequestOf } from './app-return.ts';
import { sessionCookie, sessionTokenOf, signInAttemptOf, signInCookie } from './cookies.ts';
import { hostedUserOf } from './guard.ts';
import { IdTokenError } from './id-token.ts';
import { OidcError } from './oidc-client.ts';
import { roleFor } from './roles.ts';
import { createSession, endSession, recordSignIn } from './store.ts';

export interface HostedRouteDeps {
  db: Db;
  workspaceId: string;
  hosted?: HostedAccess | null;
}

const SECRET = /^[A-Za-z0-9_-]{43}$/;
const callbackSchema = z.object({
  state: z.string().regex(SECRET).optional(),
  code: z.string().min(1).max(4096).optional(),
  error: z.string().max(200).optional(),
});

const passToNotFound: RequestHandler = (_req, _res, next) => next();

function codeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function failSignIn(res: Response, status: number, error: string): void {
  res.set('Cache-Control', 'no-store').status(status).json({ error });
}

function signInFailure(error: unknown): string | null {
  if (error instanceof OidcError || error instanceof IdTokenError) return error.message;
  return null;
}

export function hostedRoutes({ db, workspaceId, hosted }: HostedRouteDeps): Router {
  const router = Router();
  if (!hosted) {
    router.get('/hosted/sign-in', passToNotFound);
    router.get('/hosted/callback', passToNotFound);
    router.get('/hosted/me', passToNotFound);
    router.post('/hosted/sign-out', passToNotFound);
    return router;
  }

  router.get('/hosted/sign-in', async (req, res) => {
    const state = newSecret();
    const nonce = newSecret();
    const codeVerifier = newSecret();
    let url: string;
    try {
      url = await hosted.oidc.authorizationUrl({
        state,
        nonce,
        codeChallenge: codeChallenge(codeVerifier),
      });
    } catch (error) {
      const reason = signInFailure(error);
      if (reason === null) throw error;
      console.error('Hosted sign-in could not start:', reason);
      failSignIn(res, 502, 'The identity provider could not be reached. Try again.');
      return;
    }
    const back = returnRequestOf(req.query.request);
    if (back) res.append('Set-Cookie', appReturnCookie(back));
    res
      .set('Cache-Control', 'no-store')
      .append('Set-Cookie', signInCookie({ state, nonce, codeVerifier }))
      .redirect(302, url);
  });

  router.get('/hosted/callback', async (req: Request, res) => {
    res.append('Set-Cookie', signInCookie(null));
    const query = callbackSchema.safeParse(req.query);
    if (!query.success || !query.data.state) {
      failSignIn(res, 400, 'This sign-in link is not valid. Start again.');
      return;
    }
    const attempt = signInAttemptOf(req.headers.cookie);
    if (!attempt || !sameSecret(attempt.state, query.data.state)) {
      failSignIn(res, 400, 'This sign-in has expired or was started elsewhere. Start again.');
      return;
    }
    if (query.data.error || !query.data.code) {
      failSignIn(res, 403, 'The identity provider did not sign you in.');
      return;
    }
    let claims;
    try {
      claims = await hosted.oidc.signIn(query.data.code, attempt.codeVerifier, attempt.nonce);
    } catch (error) {
      const reason = signInFailure(error);
      if (reason === null) throw error;
      console.error('Hosted sign-in failed:', reason);
      failSignIn(res, 502, 'Sign-in could not be completed. Try again.');
      return;
    }
    const role = roleFor(claims, hosted.settings);
    if (!role) {
      failSignIn(res, 403, 'This account may not sign in to this Spark.');
      return;
    }
    const userId = await recordSignIn(db, workspaceId, {
      issuer: hosted.settings.issuer,
      subject: claims.subject,
      email: claims.email,
      name: claims.name,
      role,
    });
    const token = newSecret();
    await createSession(db, userId, secretHash(token));
    const back = appReturnPathOf(req.headers.cookie);
    if (back) res.append('Set-Cookie', appReturnCookie(null));
    res
      .set('Cache-Control', 'no-store')
      .append('Set-Cookie', sessionCookie(token))
      .redirect(302, back ?? '/');
  });

  router.get('/hosted/me', (_req, res) => {
    const user = hostedUserOf(res);
    const me: HostedMe = {
      email: user?.email ?? null,
      name: user?.name ?? null,
      role: user?.role ?? null,
      sparkName: hosted.settings.name,
    };
    res.json(me);
  });

  router.post('/hosted/sign-out', async (req, res) => {
    const token = sessionTokenOf(req.headers.cookie);
    if (token) await endSession(db, secretHash(token));
    res.append('Set-Cookie', sessionCookie(null)).status(204).end();
  });

  return router;
}
