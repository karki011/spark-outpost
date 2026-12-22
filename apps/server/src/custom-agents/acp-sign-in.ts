import type { AgentLaunch } from '../agents/acp/agents.ts';
import { testCustomAgent, type AgentTestDeps, type AgentTestOutcome } from './test-agent.ts';

const SIGN_IN_TIMEOUT_MS = 5 * 60_000;

export interface AcpSignIn {
  agentId: string;
  name: string;
  launch: AgentLaunch;
  methodId: string;
}

export interface AcpSignIns {
  run(signIn: AcpSignIn, deps: AgentTestDeps): Promise<AgentTestOutcome | null>;
  cancel(agentId: string): void;
}

function unfinished({ message }: AgentTestOutcome): AgentTestOutcome {
  const said = `The sign-in didn’t finish. ${message} Try again.`;
  return {
    problem: 'needs_sign_in',
    message: said.replace(/( Try again\.)+$/, ' Try again.'),
    probe: null,
  };
}

export function acpSignIns(timeoutMs = SIGN_IN_TIMEOUT_MS): AcpSignIns {
  const running = new Map<string, AbortController>();
  return {
    async run({ agentId, name, launch, methodId }, deps) {
      running.get(agentId)?.abort();
      const controller = new AbortController();
      const { signal } = controller;
      running.set(agentId, controller);
      try {
        const signIn = { ...deps, signal, timeoutMs, authenticate: methodId };
        const signedIn = await testCustomAgent(name, launch, signIn);
        if (signal.aborted) return null;
        if (signedIn.problem === 'failed') return unfinished(signedIn);
        if (signedIn.problem !== null) return signedIn;
        const kept = await testCustomAgent(name, launch, { ...deps, signal });
        if (signal.aborted) return null;
        if (kept.problem !== 'needs_sign_in') return kept;
        const message = `${name} accepted the sign-in but didn’t keep it for its next start. Sign in the way its own docs say, then test again.`;
        return { ...kept, message };
      } finally {
        if (running.get(agentId) === controller) running.delete(agentId);
      }
    },
    cancel(agentId) {
      running.get(agentId)?.abort();
    },
  };
}
