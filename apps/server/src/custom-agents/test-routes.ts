import { Router, type Request, type Response } from 'express';
import {
  customAgentSignInRequestSchema,
  type CreateTerminalResponse,
  type CustomAgent,
  type CustomAgentProbe,
  type CustomAgentTestResult,
} from '@spark-outpost/contracts';
import type { LoginShellEnv } from '../agents/acp/agent-env.ts';
import type { AgentLaunch } from '../agents/acp/agents.ts';
import { paramId, parseBody } from '../api/validation.ts';
import { acpV2Enabled } from '../persistence/acp-v2-settings.ts';
import {
  getCustomAgent,
  updateCustomAgent,
  type CustomAgentChange,
} from '../persistence/custom-agents.ts';
import type { Db } from '../persistence/db.ts';
import type { SecretStore } from '../setup/secrets.ts';
import type { TerminalSessions } from '../terminal/sessions.ts';
import type { AcpSignIns } from './acp-sign-in.ts';
import { customAgentLaunch, missingInstalledCopy } from './launch.ts';
import { readAgentSecrets } from './secrets.ts';
import { signInLaunch, withoutAuthEnv } from './sign-in.ts';
import { testCustomAgent, testRecord, type AgentTestOutcome } from './test-agent.ts';

export interface AgentTestRouteDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  loginEnv: LoginShellEnv;
  terminals: Pick<TerminalSessions, 'createSetup'>;
  signIns: AcpSignIns;
}

const NO_AGENT = 'That agent was not found.';
const TEST_FIRST = 'Test the agent again, then sign in.';
const SIGN_IN_STOPPED = 'The sign-in was cancelled.';

function defaultsFrom(agent: CustomAgent, probe: CustomAgentProbe): CustomAgentChange {
  const { defaults } = agent;
  if (defaults.model || defaults.mode || defaults.effort) return {};
  return { defaults: probe.current };
}

export function agentTestRoutes(deps: AgentTestRouteDeps): Router {
  const { db, workspaceId, secrets, loginEnv, signIns } = deps;
  const router = Router();

  const testDeps = async () => ({ loginEnv, acpV2: await acpV2Enabled(db, workspaceId) });

  const saveTest = async (
    agent: CustomAgent,
    outcome: AgentTestOutcome,
  ): Promise<CustomAgentTestResult> => {
    const record = testRecord(outcome, agent.source);
    const message = (await missingInstalledCopy(agent)) ?? record.message;
    const lastTest = { ...record, message };
    const probe = outcome.probe ? withoutAuthEnv(outcome.probe) : null;
    const change = probe ? { probe, ...defaultsFrom(agent, probe) } : {};
    const saved = await updateCustomAgent(db, workspaceId, agent.id, { ...change, lastTest });
    return { ok: outcome.problem === null, ...lastTest, agent: saved ?? agent };
  };

  const launchOf = async (
    req: Request,
    res: Response,
  ): Promise<{ agent: CustomAgent; launch: AgentLaunch } | null> => {
    const agent = await getCustomAgent(db, workspaceId, paramId(req));
    if (!agent) {
      res.status(404).json({ error: NO_AGENT });
      return null;
    }
    const launch = customAgentLaunch(agent, await readAgentSecrets(secrets, agent.id));
    return { agent, launch };
  };

  const signInTo = async (req: Request, res: Response, type: 'agent' | 'terminal') => {
    const { methodId } = parseBody(customAgentSignInRequestSchema, req);
    const found = await launchOf(req, res);
    if (!found) return null;
    const missing = await missingInstalledCopy(found.agent);
    const offered = found.agent.probe?.auth.find((entry) => entry.id === methodId);
    if (!missing && offered?.type === type) return { ...found, methodId };
    res.status(409).json({ error: missing ?? TEST_FIRST });
    return null;
  };

  router.post('/custom-agents/:id/test', async (req, res) => {
    const found = await launchOf(req, res);
    if (!found) return;
    const { agent, launch } = found;
    res.json(await saveTest(agent, await testCustomAgent(agent.name, launch, await testDeps())));
  });

  router.post('/custom-agents/:id/sign-in', async (req, res) => {
    const found = await signInTo(req, res, 'terminal');
    if (!found) return;
    const { agent, launch, methodId } = found;
    const { probe } = await testCustomAgent(agent.name, launch, await testDeps());
    const method = probe?.auth.find((entry) => entry.id === methodId);
    if (method?.type !== 'terminal') {
      res.status(409).json({ error: TEST_FIRST });
      return;
    }
    const started: CreateTerminalResponse = deps.terminals.createSetup({
      entry: null,
      ...signInLaunch(launch, method),
    });
    res.status(201).json(started);
  });

  router.post('/custom-agents/:id/authenticate', async (req, res) => {
    const found = await signInTo(req, res, 'agent');
    if (!found) return;
    const { agent, launch, methodId } = found;
    const signIn = { agentId: agent.id, name: agent.name, launch, methodId };
    const outcome = await signIns.run(signIn, await testDeps());
    if (outcome) res.json(await saveTest(agent, outcome));
    else res.status(409).json({ error: SIGN_IN_STOPPED });
  });

  router.post('/custom-agents/:id/authenticate/cancel', (req, res) => {
    signIns.cancel(paramId(req));
    res.status(204).end();
  });

  return router;
}
