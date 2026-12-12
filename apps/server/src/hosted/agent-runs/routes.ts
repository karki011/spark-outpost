import { Router, type Response } from 'express';
import {
  agentFollowUpRequestSchema,
  startAgentRunRequestSchema,
  type AgentRunView,
} from '@spark-outpost/contracts';
import { paramId, parseBody } from '../../api/validation.ts';
import { HostedRunForbiddenError, runActor } from '../run-access.ts';
import { handleAgentMcp } from './mcp.ts';
import {
  agentRepositories,
  followUpAgentRun,
  readAgentRun,
  startAgentRun,
  stopAgentRun,
  type AgentActor,
  type AgentRunDeps,
} from './service.ts';

export function agentActorOf(res: Response): AgentActor {
  const actor = runActor(res, true);
  if (actor.kind !== 'agent') throw new HostedRunForbiddenError('Use an agent token.');
  return actor;
}

export function agentRunRoutes(deps: AgentRunDeps): Router {
  const router = Router();

  router.get('/agent/repositories', async (_req, res) => {
    res.json(await agentRepositories(deps, agentActorOf(res)));
  });

  router.post('/agent/runs', async (req, res) => {
    const actor = agentActorOf(res);
    const runId = await startAgentRun(deps, actor, parseBody(startAgentRunRequestSchema, req));
    const view: AgentRunView | null = actor.grant.scopes.includes('run:read')
      ? await readAgentRun(deps, actor, runId)
      : null;
    res.status(201).json({ runId, run: view });
  });

  router.get('/agent/runs/:id', async (req, res) => {
    res.json(await readAgentRun(deps, agentActorOf(res), paramId(req)));
  });

  router.post('/agent/runs/:id/messages', async (req, res) => {
    const actor = agentActorOf(res);
    const runId = paramId(req);
    await followUpAgentRun(deps, actor, runId, parseBody(agentFollowUpRequestSchema, req));
    res.status(201).json({ runId });
  });

  router.post('/agent/runs/:id/stop', async (req, res) => {
    const outcome = await stopAgentRun(deps, agentActorOf(res), paramId(req));
    res.status(outcome === 'stopping' ? 202 : 200).json({ outcome });
  });

  router.post('/agent/mcp', async (req, res) => {
    await handleAgentMcp(deps, agentActorOf(res), req, res);
  });

  return router;
}
