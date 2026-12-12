import { Router, type Response } from 'express';
import {
  createAgentTokenRequestSchema,
  type AgentTokenList,
  type CreateAgentTokenResponse,
} from '@spark-outpost/contracts';
import { BadRequestError, paramId, parseBody } from '../../api/validation.ts';
import type { Db } from '../../persistence/db.ts';
import { hostedUserOf } from '../guard.ts';
import { HostedRunForbiddenError } from '../run-access.ts';
import type { HostedRunSettings } from '../run-settings.ts';
import type { HostedUser } from '../store.ts';
import { signingKeyFor, type SigningSecrets } from './signing.ts';
import { createAgentToken, listAgentTokens, newAgentToken, revokeAgentToken } from './store.ts';

export interface AgentTokenRouteDeps {
  db: Db;
  workspaceId: string;
  settings: Pick<HostedRunSettings, 'repositories'>;
  secrets: SigningSecrets;
}

function signedIn(res: Response): HostedUser {
  const user = hostedUserOf(res);
  if (!user) throw new HostedRunForbiddenError('Sign in first.');
  return user;
}

export function agentTokenRoutes(deps: AgentTokenRouteDeps): Router {
  const router = Router();
  const { db, workspaceId } = deps;

  router.get('/hosted/agent-tokens', async (_req, res) => {
    const body: AgentTokenList = {
      tokens: await listAgentTokens(db, workspaceId, signedIn(res)),
    };
    res.set('Cache-Control', 'no-store').json(body);
  });

  router.post('/hosted/agent-tokens', async (req, res) => {
    const user = signedIn(res);
    const request = parseBody(createAgentTokenRequestSchema, req);
    const known = new Set(deps.settings.repositories.map((repository) => repository.id));
    const repositories = [...new Set(request.repositories)];
    if (!repositories.every((id) => known.has(id))) {
      throw new BadRequestError('Pick from this Spark’s repositories.');
    }
    const scopes = [...new Set(request.scopes)];
    if (request.pullRequests && !scopes.includes('run:create')) {
      throw new BadRequestError('Opening pull requests needs “Start runs”.');
    }
    const secret = newAgentToken();
    const token = await createAgentToken(db, user, secret, {
      name: request.name,
      repositories,
      scopes,
      pullRequests: request.pullRequests,
      days: request.days,
    });
    const signingKey = await signingKeyFor(deps.secrets, token.id).catch(async (error: unknown) => {
      await revokeAgentToken(db, workspaceId, user, token.id);
      throw error;
    });
    const body: CreateAgentTokenResponse = { token, secret, signingKey };
    res.set('Cache-Control', 'no-store').status(201).json(body);
  });

  router.delete('/hosted/agent-tokens/:id', async (req, res) => {
    const revoked = await revokeAgentToken(db, workspaceId, signedIn(res), paramId(req));
    if (!revoked) {
      res.status(404).json({ error: 'Token not found.' });
      return;
    }
    res.status(204).end();
  });

  return router;
}
