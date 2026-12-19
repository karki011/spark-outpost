import { objectFields } from '../object-fields.ts';
import type { ItemStatus } from './item-status.ts';
import type { Fields } from './setup.ts';
import { opaqueTaskId, taskIdOf, type TaskTarget } from './task-ids.ts';
import type { TaskOutputs } from './task-output.ts';

export const UNREPORTED_END = 'The agent stopped listing this work without saying how it ended.';
const OPAQUE_TITLE_MAX = 80;

interface ListedItem {
  target: TaskTarget | null;
  title: string | null;
  canStop: boolean;
}

export interface BackgroundList {
  see(items: unknown): Fields[];
  refresh(): Fields[];
  reported(): boolean;
  liveToolCalls(): string[];
}

function knownId(item: Fields): unknown {
  if (item.type === 'subagent') return item.sessionId;
  if (item.type === 'terminal') return item.terminalId;
  return item.type === 'tool_call' ? item.toolCallId : null;
}

function targetOf(sessionId: string, item: Fields): TaskTarget | null {
  const id = knownId(item);
  if (typeof id !== 'string' || !id) return null;
  return { sessionId, type: item.type as TaskTarget['type'], id };
}

function opaqueTitle(item: Fields): string {
  const type = typeof item.type === 'string' && item.type ? item.type : 'unknown';
  return `Background work (${type.slice(0, OPAQUE_TITLE_MAX)})`;
}

export function createBackgroundList(
  sessionId: string,
  status: ItemStatus,
  childCancellable: (sessionId: string) => boolean,
  outputs?: TaskOutputs,
): BackgroundList {
  let listed = new Map<string, ListedItem>();
  let reported = false;

  const stoppable = (target: TaskTarget | null): boolean => {
    if (target === null) return false;
    return target.type === 'subagent'
      ? childCancellable(target.id)
      : status.cancellable(target.type, target.id);
  };

  const spawned = (asyncTaskId: string, item: ListedItem): Fields => {
    const { target, title, canStop } = item;
    const outputFilePath = target?.type === 'terminal' ? outputs?.pathOf(asyncTaskId) : null;
    return {
      sessionUpdate: 'async_task_spawned',
      asyncTaskId,
      ...(target ? { toolCallId: target.id } : {}),
      ...(title ? { description: title } : {}),
      ...(target?.type === 'subagent' ? { taskType: 'sparkV2Subagent' } : {}),
      ...(outputFilePath ? { outputFilePath } : {}),
      canStop,
    };
  };

  const ended = (asyncTaskId: string, { target }: ListedItem): Fields => {
    const sessionUpdate = 'async_task_state_update';
    if (target?.type === 'subagent') return { sessionUpdate, asyncTaskId, state: 'completed' };
    const outcome = target ? status.outcome(target.type, target.id) : null;
    return outcome
      ? { sessionUpdate, asyncTaskId, state: outcome }
      : { sessionUpdate, asyncTaskId, state: 'stopped', summary: UNREPORTED_END };
  };

  const listedItem = (value: unknown): [string, ListedItem] | null => {
    const item = objectFields(value);
    const target = targetOf(sessionId, item);
    if (target?.type === 'subagent' && target.id === sessionId) return null;
    if (target) return [taskIdOf(target), { target, title: null, canStop: stoppable(target) }];
    return [
      opaqueTaskId(sessionId, item),
      { target: null, title: opaqueTitle(item), canStop: false },
    ];
  };

  const names = (type: TaskTarget['type'], id: string): boolean =>
    listed.has(taskIdOf({ sessionId, type, id }));

  return {
    see(items) {
      reported = Array.isArray(items);
      if (!Array.isArray(items)) return [];
      const next = new Map<string, ListedItem>();
      const updates: Fields[] = [];
      for (const value of items) {
        const entry = listedItem(value);
        if (!entry || next.has(entry[0])) continue;
        const [asyncTaskId, item] = entry;
        const before = listed.get(asyncTaskId);
        if (!before) updates.push(spawned(asyncTaskId, item));
        else if (before.canStop !== item.canStop) {
          updates.push({
            sessionUpdate: 'async_task_progress',
            asyncTaskId,
            canStop: item.canStop,
          });
        }
        next.set(asyncTaskId, item);
      }
      for (const [asyncTaskId, item] of listed) {
        if (next.has(asyncTaskId)) continue;
        outputs?.ended(asyncTaskId);
        updates.push(ended(asyncTaskId, item));
      }
      listed = next;
      return updates;
    },
    refresh() {
      const updates: Fields[] = [];
      for (const [asyncTaskId, item] of listed) {
        const canStop = stoppable(item.target);
        if (canStop === item.canStop) continue;
        item.canStop = canStop;
        updates.push({ sessionUpdate: 'async_task_progress', asyncTaskId, canStop });
      }
      return updates;
    },
    reported: () => reported,
    liveToolCalls() {
      const open = status.openToolCalls();
      if (!reported) return open;
      return open.filter(
        (id) =>
          names('tool_call', id) ||
          names('terminal', id) ||
          status.terminalsOf(id).some((terminalId) => names('terminal', terminalId)),
      );
    },
  };
}
