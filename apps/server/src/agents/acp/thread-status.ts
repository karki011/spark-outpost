import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { z } from 'zod';
import type { ProviderOutput } from '../../providers/provider.ts';
import type { MainAgent } from './main-agent.ts';
import { subagentMark } from './subagent-stream.ts';

const statusSchema = z.object({
  codex: z.object({ threadStatus: z.object({ type: z.enum(['active', 'idle']) }) }),
});

function threadWorks(update: SessionUpdate): boolean | null {
  if (update.sessionUpdate !== 'session_info_update' || subagentMark(update)) return null;
  const status = statusSchema.safeParse(update._meta);
  return status.success ? status.data.codex.threadStatus.type === 'active' : null;
}

export function createThreadMainAgent(push: (outputs: ProviderOutput[]) => void): MainAgent {
  let working: boolean | null = null;
  return {
    see(update) {
      const next = threadWorks(update);
      if (next === null || next === working) return;
      working = next;
      push([{ kind: 'main_agent', working }]);
    },
    prompted: () => undefined,
    parked: () => undefined,
    noting: (steering) => steering,
    dispose: () => undefined,
  };
}
