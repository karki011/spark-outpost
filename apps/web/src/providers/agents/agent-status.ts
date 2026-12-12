import { customAgentReady, type CustomAgent } from '@spark-outpost/contracts';
import type { TileStatus } from '../tile-status.ts';

export function needsSignIn(agent: Pick<CustomAgent, 'probe'>): boolean {
  const { probe } = agent;
  return probe !== null && !customAgentReady(agent) && probe.auth.length > 0;
}

export function agentStatus(agent: Pick<CustomAgent, 'probe'>): TileStatus {
  if (!agent.probe) {
    return { tone: 'off', label: 'Not tested', hint: 'Open it to test it' };
  }
  if (customAgentReady(agent)) {
    return { tone: 'ok', label: 'Connected · ACP agent', hint: 'Not reviewed by Spark' };
  }
  if (needsSignIn(agent)) {
    return { tone: 'warn', label: 'Needs sign-in', hint: 'Open it to sign in' };
  }
  return { tone: 'warn', label: 'Not ready', hint: 'It reported no models. Test it again.' };
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function offerLine(agent: Pick<CustomAgent, 'probe'>): string | null {
  const probe = agent.probe;
  if (!probe || !customAgentReady(agent)) return null;
  const parts = [
    probe.models.length > 0 ? count(probe.models.length, 'model', 'models') : null,
    probe.efforts.length > 0 ? 'effort' : null,
    probe.modes.length > 0 ? count(probe.modes.length, 'mode', 'modes') : null,
  ].filter((part): part is string => part !== null);
  if (parts.length === 0) return null;
  const last = parts.pop();
  return `Offers ${parts.length > 0 ? `${parts.join(', ')} and ${last}` : last}`;
}

export function modelName(agent: Pick<CustomAgent, 'probe' | 'defaults'>): string | null {
  const id = agent.defaults.model ?? agent.probe?.current.model ?? null;
  if (!id) return null;
  return agent.probe?.models.find((model) => model.id === id)?.label ?? id;
}
