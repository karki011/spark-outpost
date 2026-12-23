import {
  APPROVAL_DECIDED,
  APPROVAL_REQUESTED,
  EventType,
  SPARK_ACTION_KIND,
  type RunEvent,
} from '@spark-outpost/contracts';
import type { ProviderOutput } from '../providers/provider.ts';
import type { Append } from './agent-turn.ts';

type TextDelta = Extract<ProviderOutput, { kind: 'text_delta' }>;

export function settlesLeadWord(output: ProviderOutput): boolean {
  if (output.kind === 'message_ended') return true;
  if (output.kind === 'main_agent') return !output.working;
  if (output.kind === 'step_started') return output.tool === true && !output.subagent;
  if (output.kind === 'tool_started' || output.kind === 'command_started') return !output.subagent;
  return false;
}

interface CardChange {
  id: string;
  opens: boolean;
  waits: boolean;
}

function leadCardChange(event: RunEvent): CardChange | null {
  if (event.type !== EventType.CUSTOM) return null;
  const card = event.value as { id: string; kind?: string; payload?: { subagent?: string } } | null;
  if (!card) return null;
  if (event.name === APPROVAL_DECIDED) return { id: card.id, opens: false, waits: false };
  if (event.name !== APPROVAL_REQUESTED || card.payload?.subagent) return null;
  return { id: card.id, opens: true, waits: card.kind !== SPARK_ACTION_KIND };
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
  const openCards = new Set<string>();
  return {
    async append(event, options) {
      const change = leadCardChange(event);
      if (change?.opens) {
        if (change.waits) openCards.add(change.id);
        await reply.releaseWord();
      } else if (change) {
        openCards.delete(change.id);
      }
      return append(event, options);
    },
    async before(output) {
      if (settlesLeadWord(output)) await reply.releaseWord();
    },
    async write(output) {
      await reply.write(output);
      if (openCards.size > 0) await reply.releaseWord();
    },
  };
}
