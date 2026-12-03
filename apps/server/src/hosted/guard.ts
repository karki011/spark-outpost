import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { API_TOKEN_HEADER } from '@spark-outpost/contracts';
import { matchesRoute, routeSegments, type RoutePattern } from '../api/route-match.ts';
import { MUTATING_METHODS, refusedForShape } from '../api/security.ts';
import type { Db } from '../persistence/db.ts';
import { secretHash } from '../remote/session.ts';
import { SIGN_IN_PATH, publicPatterns, signedInPatterns, type HostedAccess } from './access.ts';
import { sessionTokenOf } from './cookies.ts';
import { withCurrentRole } from './session-roles.ts';
import { sessionUser, type HostedUser } from './store.ts';

export interface HostedGuardDeps {
  db: Db;
  workspaceId: string;
  hosted: HostedAccess;
}

const HEALTH: RoutePattern = { method: 'GET', segments: ['api', 'health'] };
const USER_LOCAL = 'hostedUser';

function refuse(res: Response, status: number, error: string): void {
  res.status(status).json({ error });
}

function requestShape(req: Request): { method: string; segments: string[] } {
  return { method: req.method === 'HEAD' ? 'GET' : req.method, segments: routeSegments(req.path) };
}

function anyMatch(patterns: readonly RoutePattern[], req: Request): boolean {
  const { method, segments } = requestShape(req);
  return patterns.some((pattern) => matchesRoute(pattern, method, segments));
}

function isPageRequest(req: Request): boolean {
  const { method, segments } = requestShape(req);
  return method === 'GET' && segments[0] !== 'api';
}

export function hostedUserOf(res: Response): HostedUser | null {
  return (res.locals[USER_LOCAL] as HostedUser | undefined) ?? null;
}

export function hostedGuard({ db, workspaceId, hosted }: HostedGuardDeps): RequestHandler {
  const { publicHost, publicOrigin } = hosted.settings;

  const admit = async (req: Request, res: Response, next: NextFunction) => {
    if (anyMatch([HEALTH], req)) {
      next();
      return;
    }
    if ((req.headers.host ?? '').toLowerCase() !== publicHost) {
      refuse(res, 403, 'Use this Spark’s public address.');
      return;
    }
    const origin = req.headers.origin;
    if (origin ? origin !== publicOrigin : MUTATING_METHODS.has(req.method)) {
      refuse(res, 403, 'This origin is not allowed.');
      return;
    }
    delete req.headers[API_TOKEN_HEADER];
    if (anyMatch(publicPatterns, req)) {
      next();
      return;
    }
    const token = sessionTokenOf(req.headers.cookie);
    const stored = token ? await sessionUser(db, workspaceId, secretHash(token)) : null;
    const user = stored ? await withCurrentRole(db, stored, hosted.settings) : null;
    if (!user) {
      if (isPageRequest(req)) res.set('Cache-Control', 'no-store').redirect(302, SIGN_IN_PATH);
      else refuse(res, 401, 'Sign in first.');
      return;
    }
    res.locals[USER_LOCAL] = user;
    if (!isPageRequest(req) && !anyMatch(signedInPatterns, req)) {
      refuse(res, 403, 'This is not available on a hosted Spark yet.');
      return;
    }
    if (refusedForShape(req, res)) return;
    if (isPageRequest(req)) res.set('Cache-Control', 'no-store');
    next();
  };

  return (req, res, next) => {
    admit(req, res, next).catch(next);
  };
}
