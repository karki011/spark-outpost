import {
  customAgentReady,
  reportedNoChoices,
  type CustomAgent,
  type InstalledAgent,
} from '@spark-outpost/contracts';
import type { TileStatus } from '../tile-status.ts';

type Tested = Pick<CustomAgent, 'probe' | 'lastTest'>;

export function needsSignIn({ probe, lastTest }: Tested): boolean {
  if (lastTest) return lastTest.problem === 'needs_sign_in';
  return probe !== null && reportedNoChoices(probe) && probe.auth.length > 0;
}

export function failedTest({ lastTest }: Tested): string | null {
  if (!lastTest?.problem || lastTest.problem === 'needs_sign_in') return null;
  return lastTest.message;
}

export function agentStatus(agent: Tested, installed: InstalledAgent | null = null): TileStatus {
  if (installed?.state === 'missing_file') {
    return { tone: 'warn', label: 'Missing file', hint: `Reinstall ${installed.version}` };
  }
  if (installed?.state === 'missing_program') {
    return { tone: 'warn', label: `Needs ${installed.method}`, hint: 'Open it to see how' };
  }
  if (failedTest(agent)) {
    return { tone: 'warn', label: 'Test failed', hint: 'Open it to see why' };
  }
  if (!agent.probe) {
    return { tone: 'off', label: 'Not tested', hint: 'Open it to test it' };
  }
  if (customAgentReady(agent)) {
    const update = installed?.updateAvailable;
    return {
      tone: 'ok',
      label: 'Connected · ACP agent',
      hint: update ? `Update to ${update} available` : 'Not reviewed by Spark',
    };
  }
  if (needsSignIn(agent)) {
    return { tone: 'warn', label: 'Needs sign-in', hint: 'Open it to sign in' };
  }
  return { tone: 'warn', label: 'Not ready', hint: 'It reported no models. Test it again.' };
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function offerLine(agent: Tested): string | null {
  const probe = agent.probe;
  if (!probe || !customAgentReady(agent)) return null;
  const parts = [
    probe.models.length > 0 ? count(probe.models.length, 'model', 'models') : null,
    probe.efforts.length > 0 ? 'effort' : null,
    probe.modes.length > 0 ? count(probe.modes.length, 'mode', 'modes') : null,
  ].filter((part): part is string => part !== null);
  if (parts.length === 0) return 'Lists no models or modes, so chats use its own settings';
  const last = parts.pop();
  return `Offers ${parts.length > 0 ? `${parts.join(', ')} and ${last}` : last}`;
}

export function modelName(agent: Pick<CustomAgent, 'probe' | 'defaults'>): string | null {
  const id = agent.defaults.model ?? agent.probe?.current.model ?? null;
  if (!id) return null;
  return agent.probe?.models.find((model) => model.id === id)?.label ?? id;
}

export function agentOrigin(
  agent: Pick<CustomAgent, 'source'>,
  installed: Pick<InstalledAgent, 'maker'> | null,
): string {
  if (agent.source === 'command') return 'by your command';
  return installed?.maker
    ? `by ${installed.maker} · from the ACP registry`
    : 'from the ACP registry';
}
