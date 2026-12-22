import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import type * as acp from '@agentclientprotocol/sdk/unstable';
import type {
  CustomAgentAuthMethod,
  CustomAgentProbe,
  CustomAgentSource,
  CustomAgentTest,
  CustomAgentTestProblem,
} from '@spark-outpost/contracts';
import type { AgentLaunch } from '../agents/acp/agents.ts';
import type { LoginShellEnv } from '../agents/acp/agent-env.ts';
import { signedOutError } from '../agents/acp/auth-status.ts';
import { customAgentDefinition } from '../agents/acp/custom-agent-definition.ts';
import { probeCapabilities } from '../agents/acp/probe.ts';
import { currentValue } from '../agents/acp/session-config.ts';
import type { ProviderCapabilityReport } from '../providers/provider.ts';
import { childEnvironment } from '../setup/environment.ts';

export interface AgentTestOutcome {
  problem: CustomAgentTestProblem | null;
  message: string;
  probe: CustomAgentProbe | null;
}

export interface AgentTestDeps {
  acpV2?: boolean;
  loginEnv?: LoginShellEnv | undefined;
  env?: Record<string, string> | undefined;
  timeoutMs?: number;
  authenticate?: string;
  signal?: AbortSignal;
}

const TEST_MESSAGE_MAX = 4000;

const NOT_ACP =
  'It started but didn’t speak ACP. This is often a missing `acp` argument; check the arguments.';

const INSTALLED_NOT_ACP =
  'It started but didn’t speak ACP, so this version may be broken. Ask its maker, or try a later version.';

export function testRecord(
  { problem, message }: Pick<AgentTestOutcome, 'problem' | 'message'>,
  source: CustomAgentSource,
): CustomAgentTest {
  const said = source === 'registry' && problem === 'not_acp' ? INSTALLED_NOT_ACP : message;
  return { problem, message: said.slice(0, TEST_MESSAGE_MAX) };
}

async function runnable(path: string): Promise<'ok' | 'missing' | 'not_executable'> {
  try {
    await access(path, constants.F_OK);
  } catch {
    return 'missing';
  }
  try {
    await access(path, constants.X_OK);
    return 'ok';
  } catch {
    return 'not_executable';
  }
}

async function commandState(
  command: string,
  pathList: string,
): Promise<'ok' | 'missing' | 'not_executable'> {
  if (command.includes('/')) return isAbsolute(command) ? runnable(command) : 'missing';
  let seen: 'missing' | 'not_executable' = 'missing';
  for (const dir of pathList.split(delimiter).filter(Boolean)) {
    const state = await runnable(join(dir, command));
    if (state === 'ok') return 'ok';
    if (state === 'not_executable') seen = state;
  }
  return seen;
}

function authOf(init: acp.InitializeResponse | null): CustomAgentAuthMethod[] {
  return (init?.authMethods ?? []).map((method) => {
    if (!('type' in method) || method.type !== 'terminal') {
      return { id: method.id, name: method.name, type: 'agent' };
    }
    return {
      id: method.id,
      name: method.name,
      type: 'terminal',
      ...(method.args ? { args: method.args } : {}),
      ...(method.env ? { env: method.env } : {}),
    };
  });
}

function choices(list: readonly { id: string; label: string }[]) {
  return list.map(({ id, label }) => ({ id, label }));
}

function probeOf(
  report: ProviderCapabilityReport,
  init: acp.InitializeResponse | null,
  session: acp.NewSessionResponse | null,
): CustomAgentProbe {
  const options = session?.configOptions ?? [];
  return {
    models: choices(report.models),
    modes: choices(report.modes ?? []),
    efforts: choices(report.efforts),
    auth: authOf(init),
    current: {
      model: report.defaultModel,
      mode: report.defaultMode ?? null,
      effort: currentValue(options, 'thought_level'),
    },
    capturedAt: new Date().toISOString(),
  };
}

function failure(problem: CustomAgentTestProblem, message: string): AgentTestOutcome {
  return { problem, message, probe: null };
}

export async function testCustomAgent(
  name: string,
  launch: AgentLaunch,
  deps: AgentTestDeps = {},
): Promise<AgentTestOutcome> {
  const login =
    deps.env ?? (await deps.loginEnv?.().catch(() => null)) ?? childEnvironment(process.env);
  const state = await commandState(launch.command, login.PATH ?? '');
  if (state === 'missing') return failure('not_found', `Spark couldn’t find ${launch.command}.`);
  if (state === 'not_executable') {
    return failure('cannot_run', `${launch.command} isn’t marked as a program Spark can run.`);
  }
  let init: acp.InitializeResponse | null = null;
  let session: acp.NewSessionResponse | null = null;
  try {
    const report = await probeCapabilities(
      { ...customAgentDefinition, name },
      {
        launch,
        env: login,
        ...(deps.acpV2 !== undefined ? { acpV2: deps.acpV2 } : {}),
        ...(deps.timeoutMs ? { timeoutMs: deps.timeoutMs } : {}),
        ...(deps.authenticate !== undefined ? { authenticate: deps.authenticate } : {}),
        ...(deps.signal ? { signal: deps.signal } : {}),
        initialized: (value) => (init = value),
        opened: (value) => (session = value),
      },
    );
    return { problem: null, message: `${name} is ready.`, probe: probeOf(report, init, session) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (init === null) return failure('not_acp', NOT_ACP);
    if (message === signedOutError(name).message) {
      const probe = probeOf({ models: [], efforts: [], defaultModel: null }, init, null);
      return { problem: 'needs_sign_in', message: `Sign in to ${name} to use it.`, probe };
    }
    return failure('failed', message);
  }
}
