import { APPROVAL_REQUESTED, EventType, type RunEvent } from '@spark-outpost/contracts';
import type { ProviderOutput } from '../providers/provider.ts';
import type { Append } from './agent-turn.ts';

export function settlesLeadWord(output: ProviderOutput): boolean {
  if (output.kind === 'main_agent') return !output.working;
  if (output.kind === 'step_started') return output.tool === true && !output.subagent;
  if (output.kind === 'tool_started' || output.kind === 'command_started') return !output.subagent;
  return false;
}

function asksForLead(event: RunEvent): boolean {
  if (event.type !== EventType.CUSTOM || event.name !== APPROVAL_REQUESTED) return false;
  const card = event.value as { payload?: { subagent?: string } } | null;
  return !card?.payload?.subagent;
}

export function releasingBeforeCards(
  append: Append,
  reply: { releaseWord(): Promise<void> },
): Append {
  return async (event, options) => {
    if (asksForLead(event)) await reply.releaseWord();
    return append(event, options);
  };
}
