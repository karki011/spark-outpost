import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  agentRefusalWords,
  agentRegistryIdSchema,
  confirmedAgentVersionSchema,
  startAgentInstallRequestSchema,
  type AgentInstallList,
  type InstalledAgentList,
} from '@spark-outpost/contracts';
import { BadRequestError, paramId, parseBody } from '../api/validation.ts';
import { dismissAgentInstall, listAgentInstalls } from '../persistence/agent-installs.ts';
import { getCustomAgent } from '../persistence/custom-agents.ts';
import type { Db } from '../persistence/db.ts';
import { customAgentIcon } from '../persistence/registry-agents.ts';
import { isSparkIconPng } from '../remote-sparks/icon.ts';
import { InstallRefusedError, type AgentInstalls, type StartInstall } from './install/service.ts';

export interface InstallRouteDeps {
  db: Db;
  workspaceId: string;
  installs: AgentInstalls | null;
}

const NO_INSTALL = 'That install was not found.';
const NO_AGENT = 'That agent was not found.';
const NO_ICON = 'That agent has no icon.';

function iconFrom(png: string | null): Buffer | null {
  if (png === null) return null;
  const bytes = Buffer.from(png, 'base64');
  if (!isSparkIconPng(bytes)) throw new BadRequestError('Invalid request: icon.');
  return bytes;
}

export function refusedInstall(
  error: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (error instanceof InstallRefusedError) res.status(409).json({ error: error.message });
  else next(error);
}

export function installRoutes({ db, workspaceId, installs }: InstallRouteDeps): Router {
  const router = Router();

  const here = (): AgentInstalls => {
    if (installs) return installs;
    throw new InstallRefusedError(agentRefusalWords('not_available_here').detail);
  };

  const start = async (res: Response, input: StartInstall) => {
    const { install, started } = await here().start(input);
    res.status(started ? 202 : 200).json(install);
  };

  const knownAgent = async (req: Request, res: Response): Promise<string | null> => {
    const id = paramId(req);
    if (await getCustomAgent(db, workspaceId, id)) return id;
    res.status(404).json({ error: NO_AGENT });
    return null;
  };

  router.post('/custom-agents/registry/:registryId/install', async (req, res) => {
    const { icon, ...confirmed } = parseBody(startAgentInstallRequestSchema, req);
    const registryId = agentRegistryIdSchema.safeParse(req.params.registryId);
    if (!registryId.success) {
      res.status(404).json({ error: NO_AGENT });
      return;
    }
    const input = { registryId: registryId.data, confirmed, icon: iconFrom(icon) };
    await start(res, { kind: 'install', ...input });
  });

  router.post('/custom-agents/:id/update', async (req, res) => {
    const confirmed = parseBody(confirmedAgentVersionSchema, req);
    const agentId = await knownAgent(req, res);
    if (agentId) await start(res, { kind: 'update', agentId, confirmed });
  });

  router.post('/custom-agents/:id/reinstall', async (req, res) => {
    const agentId = await knownAgent(req, res);
    if (agentId) await start(res, { kind: 'reinstall', agentId });
  });

  router.get('/custom-agents/installs', async (_req, res) => {
    const list: AgentInstallList = {
      installs: installs ? await listAgentInstalls(db, workspaceId) : [],
    };
    res.json(list);
  });

  router.post('/custom-agents/installs/:id/cancel', async (req, res) => {
    const install = await here().cancel(paramId(req));
    if (install) res.json(install);
    else res.status(404).json({ error: NO_INSTALL });
  });

  router.delete('/custom-agents/installs/:id', async (req, res) => {
    here();
    if (await dismissAgentInstall(db, workspaceId, paramId(req))) res.status(204).end();
    else res.status(404).json({ error: NO_INSTALL });
  });

  router.get('/custom-agents/installed', async (_req, res) => {
    const list: InstalledAgentList = { agents: installs ? await installs.installedAgents() : [] };
    res.json(list);
  });

  router.get('/custom-agents/:id/icon', async (req, res) => {
    const icon = await customAgentIcon(db, workspaceId, paramId(req));
    if (!icon) {
      res.status(404).json({ error: NO_ICON });
      return;
    }
    res
      .status(200)
      .set({
        'Content-Type': 'image/png',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
        'Cache-Control': 'private, max-age=31536000, immutable',
      })
      .end(icon);
  });

  return router;
}
