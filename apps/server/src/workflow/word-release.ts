import { APPROVAL_REQUESTED, EventType, type RunEvent } from '@spark-outpost/contracts';
import type { ProviderOutput } from '../providers/provider.ts';
import type { Append } from './agent-turn.ts';

type TextDelta = Extract<ProviderOutput, { kind: 'text_delta' }>;

export function startsLeadWork(output: ProviderOutput): boolean {
  if (output.kind === 'step_started') return output.tool === true && !output.subagent;
  if (output.kind === 'tool_started' || output.kind === 'command_started') return !output.subagent;
  return false;
}

function asksForLead(event: RunEvent): boolean {
  if (event.type !== EventType.CUSTOM || event.name !== APPROVAL_REQUESTED) return false;
  const card = event.value as { payload?: { subagent?: string } } | null;
  return !card?.payload?.subagent;
}

export interface CardReply {
  releaseWord(): Promise<void>;
  write(output: TextDelta): Promise<void>;
}

export interface WordRelease {
  append: Append;
  before(output: ProviderOutput): Promise<void>;
  write(output: TextDelta): Promise<void>;
}

export function createWordRelease(append: Append, reply: CardReply): WordRelease {
  let cardShown = false;
  return {
    async append(event, options) {
      if (asksForLead(event)) {
        cardShown = true;
        await reply.releaseWord();
      }
      return append(event, options);
    },
    async before(output) {
      if (!startsLeadWork(output)) return;
      cardShown = false;
      await reply.releaseWord();
    },
    async write(output) {
      await reply.write(output);
      if (cardShown) await reply.releaseWord();
    },
  };
}
