import { objectFields } from '../object-fields.ts';
import { advertised, type Fields } from './setup.ts';

export type ItemType = 'tool_call' | 'terminal';
export type ItemOutcome = 'completed' | 'failed' | 'stopped';

export interface ItemStatus {
  see(update: Fields): void;
  cancellable(type: ItemType, id: string): boolean;
  outcome(type: ItemType, id: string): ItemOutcome | null;
  openToolCalls(): string[];
  terminalsOf(toolCallId: string): readonly string[];
}

const TOOL_OUTCOMES: Readonly<Record<string, ItemOutcome>> = {
  completed: 'completed',
  failed: 'failed',
  cancelled: 'stopped',
};

function exitOutcome(exitStatus: unknown): ItemOutcome {
  const { exitCode, signal } = objectFields(exitStatus);
  if (exitCode === 0) return 'completed';
  return typeof exitCode !== 'number' && typeof signal === 'string' ? 'stopped' : 'failed';
}

function referencedTerminals(content: readonly unknown[]): string[] {
  return content.flatMap((item) => {
    const { type, terminalId } = objectFields(item);
    return type === 'terminal' && typeof terminalId === 'string' ? [terminalId] : [];
  });
}

export function createItemStatus(): ItemStatus {
  const cancellable = new Set<string>();
  const outcomes = new Map<string, ItemOutcome>();
  const open = new Set<string>();
  const references = new Map<string, string[]>();
  const key = (type: ItemType, id: string) => JSON.stringify([type, id]);

  const noteCapabilities = (itemKey: string, update: Fields) => {
    if (!('capabilities' in update)) return;
    if (advertised(objectFields(update.capabilities).cancel)) cancellable.add(itemKey);
    else cancellable.delete(itemKey);
  };

  const ended = (itemKey: string, outcome: ItemOutcome) => {
    outcomes.set(itemKey, outcome);
    cancellable.delete(itemKey);
  };

  const seeTerminal = (id: string, update: Fields) => {
    const itemKey = key('terminal', id);
    noteCapabilities(itemKey, update);
    if (update.exitStatus) ended(itemKey, exitOutcome(update.exitStatus));
  };

  const seeToolCall = (id: string, update: Fields) => {
    const itemKey = key('tool_call', id);
    noteCapabilities(itemKey, update);
    if (update.sessionUpdate === 'tool_call_content_chunk') {
      const added = referencedTerminals([update.content]);
      if (added.length > 0) references.set(id, [...(references.get(id) ?? []), ...added]);
    } else if (Array.isArray(update.content)) {
      references.set(id, referencedTerminals(update.content));
    }
    const outcome = typeof update.status === 'string' ? TOOL_OUTCOMES[update.status] : undefined;
    if (outcome) {
      ended(itemKey, outcome);
      open.delete(id);
      references.delete(id);
    } else if (!outcomes.has(itemKey)) {
      open.add(id);
    }
  };

  return {
    see(update) {
      if (typeof update.terminalId === 'string') seeTerminal(update.terminalId, update);
      else if (typeof update.toolCallId === 'string') seeToolCall(update.toolCallId, update);
    },
    cancellable: (type, id) => cancellable.has(key(type, id)),
    outcome: (type, id) => outcomes.get(key(type, id)) ?? null,
    openToolCalls: () => [...open],
    terminalsOf: (toolCallId) => references.get(toolCallId) ?? [],
  };
}
