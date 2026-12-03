import { createHash } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  HOSTED_APP_CONNECT_PAGE,
  deviceLabel,
  hostedAppAnswerSchema,
  hostedAppAuthorizeQuerySchema,
  hostedAppSecretSchema,
  hostedAppTokenRequestSchema,
  type HostedAppAnswerResult,
  type HostedAppRequestView,
  type HostedAppTokenResponse,
} from '@spark-outpost/contracts';
import { BadRequestError, parseBody, parseQuery } from '../api/validation.ts';
import type { Db } from '../persistence/db.ts';
import { newSecret, secretHash } from '../remote/session.ts';
import { sameText } from '../setup/pkce.ts';
import type { HostedAccess } from './access.ts';
import { appReturnCookie } from './app-return.ts';
import { loopbackRedirectOf, redirectWith } from './app-redirect.ts';
import {
  allowAppRequest,
  cancelAppRequest,
  createAppRequest,
  createAppToken,
  pendingAppRequest,
  redeemAppCode,
  revokeAppToken,
} from './app-sign-in-store.ts';
import { hostedAppTokenOf, hostedUserOf } from './guard.ts';
import { withCurrentRole } from './session-roles.ts';
import { hostedUserById } from './store.ts';

export interface HostedAppRouteDeps {
  db: Db;
  workspaceId: string;
  hosted?: HostedAccess | null;
}

const BAD_CODE = 'This sign-in code is not valid. Start again from Spark Outpost.';
const GONE = 'This request has expired or was already answered. Start again from Spark Outpost.';
const ACCOUNT_CHANGED =
  'You’re signed in to a different account now. Reload this page to see which one Spark Outpost would use.';

const passToNotFound: RequestHandler = (_req, _res, next) => next();

function challengeOf(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

function requestHashOf(req: Request): string {
  const id = hostedAppSecretSchema.safeParse(req.params.id);
  if (!id.success) throw new BadRequestError('This request is not valid.');
  return secretHash(id.data);
}

function noStore(res: Response): Response {
  return res.set('Cache-Control', 'no-store');
}

export function hostedAppRoutes({ db, workspaceId, hosted }: HostedAppRouteDeps): Router {
  const router = Router();
  if (!hosted) {
    router.get('/hosted/app/authorize', passToNotFound);
    router.post('/hosted/app/token', passToNotFound);
    router.get('/hosted/app/requests/:id', passToNotFound);
    router.post('/hosted/app/requests/:id', passToNotFound);
    router.post('/hosted/app/sign-out', passToNotFound);
    return router;
  }

  router.get('/hosted/app/authorize', async (req, res) => {
    const query = parseQuery(hostedAppAuthorizeQuerySchema, req);
    const redirectUri = loopbackRedirectOf(query.redirect_uri);
    if (!redirectUri) throw new BadRequestError('This sign-in can only return to this computer.');
    const id = newSecret();
    await createAppRequest(db, workspaceId, {
      requestHash: secretHash(id),
      redirectUri,
      state: query.state,
      codeChallenge: query.code_challenge,
      device: deviceLabel(query.device),
    });
    noStore(res)
      .append('Set-Cookie', appReturnCookie(id))
      .redirect(302, `${HOSTED_APP_CONNECT_PAGE}${id}`);
  });

  router.get('/hosted/app/requests/:id', async (req, res) => {
    const pending = await pendingAppRequest(db, workspaceId, requestHashOf(req));
    if (!pending) {
      noStore(res).status(404).json({ error: GONE });
      return;
    }
    const view: HostedAppRequestView = {
      device: pending.device,
      sparkName: hosted.settings.name,
      email: hostedUserOf(res)?.email ?? null,
      account: hostedUserOf(res)?.id ?? '',
      expiresAt: pending.expiresAt.toISOString(),
    };
    noStore(res).json(view);
  });

  router.post('/hosted/app/requests/:id', async (req, res) => {
    const { answer, account } = parseBody(hostedAppAnswerSchema, req);
    const user = hostedUserOf(res);
    const requestHash = requestHashOf(req);
    if (answer === 'allow' && user && !sameText(account, user.id)) {
      noStore(res).status(409).json({ error: ACCOUNT_CHANGED });
      return;
    }
    res.append('Set-Cookie', appReturnCookie(null));
    if (answer === 'cancel' || !user) {
      const cancelled = await cancelAppRequest(db, workspaceId, requestHash);
      if (!cancelled) {
        noStore(res).status(404).json({ error: GONE });
        return;
      }
      const body: HostedAppAnswerResult = {
        redirect: redirectWith(cancelled.redirectUri, {
          error: 'access_denied',
          state: cancelled.state,
        }),
      };
      noStore(res).json(body);
      return;
    }
    const code = newSecret();
    const allowed = await allowAppRequest(db, workspaceId, requestHash, user.id, secretHash(code));
    if (!allowed) {
      noStore(res).status(404).json({ error: GONE });
      return;
    }
    const body: HostedAppAnswerResult = {
      redirect: redirectWith(allowed.redirectUri, { code, state: allowed.state }),
    };
    noStore(res).json(body);
  });

  router.post('/hosted/app/token', async (req, res) => {
    const request = parseBody(hostedAppTokenRequestSchema, req);
    const redeemed = await redeemAppCode(db, workspaceId, secretHash(request.code));
    const matches =
      redeemed !== null &&
      redeemed.live &&
      sameText(redeemed.redirectUri, request.redirect_uri) &&
      sameText(redeemed.codeChallenge, challengeOf(request.code_verifier));
    const stored = matches ? await hostedUserById(db, workspaceId, redeemed.userId) : null;
    const user = stored ? await withCurrentRole(db, stored, hosted.settings) : null;
    if (!redeemed || !user) {
      noStore(res).status(400).json({ error: BAD_CODE });
      return;
    }
    const token = newSecret();
    const expiresAt = await createAppToken(db, user.id, secretHash(token), redeemed.device);
    const body: HostedAppTokenResponse = { token, expiresAt: expiresAt.toISOString() };
    noStore(res).json(body);
  });

  router.post('/hosted/app/sign-out', async (_req, res) => {
    const token = hostedAppTokenOf(res);
    if (!token) throw new BadRequestError('This signs out an app. Use Sign out on the page.');
    await revokeAppToken(db, secretHash(token));
    res.status(204).end();
  });

  return router;
}
