import { acpV2Enabled } from '../persistence/acp-v2-settings.ts';
import { Router, type Response } from 'express';
import {
  createCustomAgentRequestSchema,
  customAgentSignInRequestSchema,
  updateCustomAgentRequestSchema,
  type CustomAgent,
  type CreateTerminalResponse,
  type FoundAgentList,
  type CustomAgentList,
  type CustomAgentProbe,
  type CustomAgentTestResult,
} from '@spark-outpost/contracts';
import { paramId, parseBody } from '../api/validation.ts';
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
import { splitAgentEnv } from './env.ts';
import { findAgents, searchFolders } from './found-agents.ts';
import { customAgentLaunch } from './launch.ts';
import { acpRegistry, type AcpRegistry } from './registry.ts';
import { signInLaunch, withoutAuthEnv } from './sign-in.ts';
import { readAgentSecrets, saveAgentSecrets } from './secrets.ts';
import { testCustomAgent } from './test-agent.ts';

export interface CustomAgentRouteDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  runCommand: RunCommand;
  loginShell: string | null;
  terminals: Pick<TerminalSessions, 'createSetup'>;
  acpRegistry?: AcpRegistry;
}

const NO_AGENT = 'That agent was not found.';

function notFound(res: Response): void {
  res.status(404).json({ error: NO_AGENT });
}

function defaultsFrom(agent: CustomAgent, probe: CustomAgentProbe): CustomAgentChange {
  const { defaults } = agent;
  if (defaults.model || defaults.mode || defaults.effort) return {};
  return { defaults: probe.current };
}

export function customAgentRoutes(deps: CustomAgentRouteDeps): Router {
  const { db, workspaceId, secrets } = deps;
  const loginEnv = loginShellEnv(deps.runCommand, deps.loginShell);
  const loginPath = loginShellPath(deps.runCommand, deps.loginShell);
  const registry = deps.acpRegistry ?? acpRegistry();
  const router = Router();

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
    if (!(await getCustomAgent(db, workspaceId, id))) return notFound(res);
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
    if (!(await deleteCustomAgent(db, workspaceId, id))) return notFound(res);
    await saveAgentSecrets(secrets, id, {});
    res.status(204).end();
  });

  router.post('/custom-agents/:id/test', async (req, res) => {
    const id = paramId(req);
    const agent = await getCustomAgent(db, workspaceId, id);
    if (!agent) return notFound(res);
    const launch = customAgentLaunch(agent, await readAgentSecrets(secrets, id));
    const outcome = await testCustomAgent(agent.name, launch, {
      loginEnv,
      acpV2: await acpV2Enabled(db, workspaceId),
    });
    const probe = outcome.probe ? withoutAuthEnv(outcome.probe) : null;
    const change = probe ? { probe, ...defaultsFrom(agent, probe) } : {};
    const saved = (await updateCustomAgent(db, workspaceId, id, change)) ?? agent;
    const result: CustomAgentTestResult = {
      ok: outcome.problem === null,
      problem: outcome.problem,
      message: outcome.message,
      agent: saved,
    };
    res.json(result);
  });

  router.post('/custom-agents/:id/sign-in', async (req, res) => {
    const { methodId } = parseBody(customAgentSignInRequestSchema, req);
    const id = paramId(req);
    const agent = await getCustomAgent(db, workspaceId, id);
    if (!agent) return notFound(res);
    const offered = agent.probe?.auth.find((entry) => entry.id === methodId);
    const launch = customAgentLaunch(agent, await readAgentSecrets(secrets, id));
    const fresh =
      offered?.type === 'terminal'
        ? (
            await testCustomAgent(agent.name, launch, {
              loginEnv,
              acpV2: await acpV2Enabled(db, workspaceId),
            })
          ).probe
        : null;
    const method = fresh?.auth.find((entry) => entry.id === methodId);
    if (method?.type !== 'terminal') {
      res.status(409).json({ error: 'Test the agent again, then sign in.' });
      return;
    }
    const started: CreateTerminalResponse = deps.terminals.createSetup({
      entry: null,
      ...signInLaunch(launch, method),
    });
    res.status(201).json(started);
  });

  return router;
}
