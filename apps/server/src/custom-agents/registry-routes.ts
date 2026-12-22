import { Router } from 'express';
import { agentRegistryIdSchema, type RegistryAgentList } from '@spark-outpost/contracts';
import type { AgentInstalls } from './install/service.ts';
import { isBuiltInAgent } from './install/decide.ts';
import { registryIcons } from './registry-icon.ts';
import type { AcpRegistry } from './registry.ts';

export interface RegistryRouteDeps {
  registry: AcpRegistry;
  installs: AgentInstalls | null;
  fetchIcon: typeof fetch;
}

const UNSUPPORTED: RegistryAgentList = { state: 'unsupported', fetchedAt: null, agents: [] };
const NOT_LISTED = 'The registry does not list that agent.';
const NO_ICON = 'That agent has no icon.';

export function registryRoutes({ registry, installs, fetchIcon }: RegistryRouteDeps): Router {
  const iconOf = registryIcons(fetchIcon, registry.url);
  const router = Router();

  router.get('/custom-agents/registry', async (_req, res) => {
    res.json(installs ? await installs.registryAgents() : UNSUPPORTED);
  });

  router.post('/custom-agents/registry/refresh', async (_req, res) => {
    res.json(installs ? await installs.registryAgents({ retry: true }) : UNSUPPORTED);
  });

  router.get('/custom-agents/registry/:registryId/preview', async (req, res) => {
    const id = agentRegistryIdSchema.safeParse(req.params.registryId);
    const preview = id.success ? await installs?.preview(id.data) : null;
    if (!preview) {
      res.status(404).json({ error: NOT_LISTED });
      return;
    }
    res.json(preview);
  });

  router.get('/custom-agents/registry/:registryId/icon', async (req, res) => {
    const entries = installs ? await registry.entries() : null;
    const entry = entries?.find(({ id }) => id === req.params.registryId && !isBuiltInAgent(id));
    const icon = entry ? await iconOf(entry) : null;
    if (!icon) {
      res.status(404).json({ error: NO_ICON });
      return;
    }
    res.json(icon);
  });

  return router;
}
