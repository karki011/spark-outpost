import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { API_TOKEN_HEADER } from '@spark-outpost/contracts';
import { matchesRoute, routeSegments, type RoutePattern } from '../api/route-match.ts';
import { MUTATING_METHODS, refusedForShape } from '../api/security.ts';
import type { Db } from '../persistence/db.ts';
import { secretHash } from '../remote/session.ts';
import {
  agentPatterns,
  cookieOnlyPatterns,
  originFreePatterns,
  publicPatterns,
  signedInPatterns,
  type HostedAccess,
} from './access.ts';
import { agentBearerUser, bearerOf, bearerUser } from './app-bearer.ts';
import type { AgentGrant } from './agent-tokens/store.ts';
import { signInPathFrom } from './app-return.ts';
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
const APP_TOKEN_LOCAL = 'hostedAppToken';
const AGENT_GRANT_LOCAL = 'hostedAgentGrant';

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

export function hostedAppTokenOf(res: Response): string | null {
  return (res.locals[APP_TOKEN_LOCAL] as string | undefined) ?? null;
}

export function hostedAgentGrantOf(res: Response): AgentGrant | null {
  return (res.locals[AGENT_GRANT_LOCAL] as AgentGrant | undefined) ?? null;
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
    const bearer = bearerOf(req.headers.authorization);
    delete req.headers.authorization;
    const origin = req.headers.origin;
    const originFree = bearer.kind !== 'none' || anyMatch(originFreePatterns, req);
    if (origin ? origin !== publicOrigin : MUTATING_METHODS.has(req.method) && !originFree) {
      refuse(res, 403, 'This origin is not allowed.');
      return;
    }
    delete req.headers[API_TOKEN_HEADER];
    if (bearer.kind === 'agent') {
      await admitAgent(req, res, next, bearer.token);
      return;
    }
    if (bearer.kind === 'none' && anyMatch(agentPatterns, req)) {
      refuse(res, sessionTokenOf(req.headers.cookie) ? 403 : 401, 'Use an agent token.');
      return;
    }
    if (bearer.kind !== 'none') {
      await admitBearer(req, res, next, bearer.kind === 'token' ? bearer.token : null);
      return;
    }
    if (anyMatch(publicPatterns, req)) {
      next();
      return;
    }
    const token = sessionTokenOf(req.headers.cookie);
    const stored = token ? await sessionUser(db, workspaceId, secretHash(token)) : null;
    const user = stored ? await withCurrentRole(db, stored, hosted.settings) : null;
    if (!user) {
      if (isPageRequest(req)) {
        res.set('Cache-Control', 'no-store').redirect(302, signInPathFrom(req.path));
      } else {
        refuse(res, 401, 'Sign in first.');
      }
      return;
    }
    res.locals[USER_LOCAL] = user;
    const allowed = anyMatch(signedInPatterns, req) || anyMatch(cookieOnlyPatterns, req);
    if (!isPageRequest(req) && !allowed) {
      refuse(res, 403, 'This is not available on a hosted Spark yet.');
      return;
    }
    if (refusedForShape(req, res)) return;
    if (isPageRequest(req)) res.set('Cache-Control', 'no-store');
    next();
  };

  const admitBearer = async (
    req: Request,
    res: Response,
    next: NextFunction,
    token: string | null,
  ) => {
    if (isPageRequest(req) || !anyMatch(signedInPatterns, req)) {
      refuse(res, 403, 'An app sign-in can’t open this.');
      return;
    }
    const user = token ? await bearerUser(db, workspaceId, token, hosted.settings) : null;
    if (!user) {
      refuse(res, 401, 'Sign in again.');
      return;
    }
    delete req.headers.cookie;
    res.locals[USER_LOCAL] = user;
    res.locals[APP_TOKEN_LOCAL] = token;
    if (refusedForShape(req, res)) return;
    next();
  };

  const admitAgent = async (req: Request, res: Response, next: NextFunction, token: string) => {
    if (!anyMatch(agentPatterns, req)) {
      refuse(res, 403, 'An agent token can’t open this.');
      return;
    }
    const bearer = await agentBearerUser(db, workspaceId, token, hosted.settings);
    if (!bearer) {
      refuse(res, 401, 'This agent token is not valid.');
      return;
    }
    delete req.headers.cookie;
    res.locals[USER_LOCAL] = bearer.user;
    res.locals[AGENT_GRANT_LOCAL] = bearer.grant;
    if (refusedForShape(req, res)) return;
    next();
  };

  return (req, res, next) => {
    admit(req, res, next).catch(next);
  };
}
