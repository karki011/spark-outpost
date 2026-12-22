import { Router, type Response } from 'express';
import {
  agentInstallActive,
  createCustomAgentRequestSchema,
  updateCustomAgentRequestSchema,
  type FoundAgentList,
  type CustomAgentList,
} from '@spark-outpost/contracts';
import { paramId, parseBody } from '../api/validation.ts';
import { listAgentInstalls } from '../persistence/agent-installs.ts';
import {
  deleteCustomAgent,
  getCustomAgent,
  insertCustomAgent,
  listCustomAgents,
  updateCustomAgent,
  type CustomAgentChange,
} from '../persistence/custom-agents.ts';
import type { Db } from '../persistence/db.ts';
import type { RunCommand } from '../setup/command.ts';
import { loginShellEnv, loginShellPath } from '../setup/login-path.ts';
import type { SecretStore } from '../setup/secrets.ts';
import type { TerminalSessions } from '../terminal/sessions.ts';
import { acpSignIns } from './acp-sign-in.ts';
import { splitAgentEnv } from './env.ts';
import { findAgents, searchFolders } from './found-agents.ts';
import { installRoutes, refusedInstall } from './install-routes.ts';
import type { AgentInstalls } from './install/service.ts';
import { registryRoutes } from './registry-routes.ts';
import { acpRegistry, type AcpRegistry } from './registry.ts';
import { readAgentSecrets, saveAgentSecrets } from './secrets.ts';
import { agentTestRoutes } from './test-routes.ts';

export interface CustomAgentRouteDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  runCommand: RunCommand;
  loginShell: string | null;
  terminals: Pick<TerminalSessions, 'createSetup'>;
  acpRegistry?: AcpRegistry;
  agentInstalls?: AgentInstalls | null;
  fetchIcon?: typeof fetch;
}

const NO_AGENT = 'That agent was not found.';
const INSTALLING =
  'Spark is installing a version of this agent. Wait for it to finish or cancel it.';
const SPARK_SETS_COMMAND = 'Spark sets the command and arguments of an agent it installed.';

function notFound(res: Response): void {
  res.status(404).json({ error: NO_AGENT });
}

export function customAgentRoutes(deps: CustomAgentRouteDeps): Router {
  const { db, workspaceId, secrets } = deps;
  const loginEnv = loginShellEnv(deps.runCommand, deps.loginShell);
  const loginPath = loginShellPath(deps.runCommand, deps.loginShell);
  const registry = deps.acpRegistry ?? acpRegistry();
  const installs = deps.agentInstalls ?? null;
  const signIns = acpSignIns();
  const router = Router();

  const activeInstalls = async (agentId: string) =>
    (await listAgentInstalls(db, workspaceId)).filter(
      (install) => install.agentId === agentId && agentInstallActive(install.state),
    );

  router.use(registryRoutes({ registry, installs, fetchIcon: deps.fetchIcon ?? fetch }));
  router.use(installRoutes({ db, workspaceId, installs }));
  router.use(
    agentTestRoutes({ db, workspaceId, secrets, loginEnv, terminals: deps.terminals, signIns }),
  );

  router.get('/custom-agents/found', async (_req, res) => {
    const entries = await registry.entries();
    const folders = searchFolders((await loginPath()) ?? process.env.PATH ?? null);
    const list: FoundAgentList = entries
      ? { agents: await findAgents(entries, folders), registry: 'ok' }
      : { agents: [], registry: 'unavailable' };
    res.json(list);
  });

  router.get('/custom-agents', async (_req, res) => {
    const list: CustomAgentList = { agents: await listCustomAgents(db, workspaceId) };
    res.json(list);
  });

  router.post('/custom-agents', async (req, res) => {
    const body = parseBody(createCustomAgentRequestSchema, req);
    const split = splitAgentEnv(body.env, {});
    const agent = await insertCustomAgent(db, workspaceId, {
      name: body.name,
      source: 'command',
      command: body.command,
      args: body.args,
      env: split.env,
      secretEnvKeys: Object.keys(split.secrets),
    });
    await saveAgentSecrets(secrets, agent.id, split.secrets);
    res.status(201).json(agent);
  });

  router.patch('/custom-agents/:id', async (req, res) => {
    const body = parseBody(updateCustomAgentRequestSchema, req);
    const id = paramId(req);
    const current = await getCustomAgent(db, workspaceId, id);
    if (!current) return notFound(res);
    if (current.source === 'registry' && (body.command !== undefined || body.args !== undefined)) {
      res.status(409).json({ error: SPARK_SETS_COMMAND });
      return;
    }
    if ((await activeInstalls(id)).length > 0) {
      res.status(409).json({ error: INSTALLING });
      return;
    }
    const { env, ...rest } = body;
    const split = env ? splitAgentEnv(env, await readAgentSecrets(secrets, id)) : null;
    const change: CustomAgentChange = split
      ? { ...rest, env: split.env, secretEnvKeys: Object.keys(split.secrets) }
      : rest;
    const agent = await updateCustomAgent(db, workspaceId, id, change);
    if (!agent) return notFound(res);
    if (split) await saveAgentSecrets(secrets, id, split.secrets);
    res.json(agent);
  });

  router.delete('/custom-agents/:id', async (req, res) => {
    const id = paramId(req);
    const stopping = await activeInstalls(id);
    if (!(await deleteCustomAgent(db, workspaceId, id))) return notFound(res);
    await saveAgentSecrets(secrets, id, {});
    signIns.cancel(id);
    for (const install of stopping) await installs?.cancel(install.id);
    res.status(204).end();
    await installs?.sweep();
  });

  router.use(refusedInstall);
  return router;
}
