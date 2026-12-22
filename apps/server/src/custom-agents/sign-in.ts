import type { CustomAgentAuthMethod, CustomAgentProbe } from '@spark-outpost/contracts';
import type { AgentLaunch } from '../agents/acp/agents.ts';

export interface SignInLaunch {
  firstCommand: string;
  env: Record<string, string>;
  ownFolder: boolean;
}

const PLAIN = /^[\w@%+=:,./-]+$/;

function quoted(value: string): string {
  return PLAIN.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}

export function signInLaunch(launch: AgentLaunch, method: CustomAgentAuthMethod): SignInLaunch {
  const words = [launch.command, ...launch.args, ...(method.args ?? [])];
  return {
    firstCommand: words.map(quoted).join(' '),
    env: { ...launch.env, ...method.env },
    ownFolder: launch.ownFolder === true,
  };
}

export function withoutAuthEnv(probe: CustomAgentProbe): CustomAgentProbe {
  const auth = probe.auth.map((method) => {
    const stored = { ...method };
    delete stored.env;
    return stored;
  });
  return { ...probe, auth };
}
