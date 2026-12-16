import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { exitCodeOf, type BackgroundTaskState } from '@spark-outpost/contracts';
import { objectFields } from './object-fields.ts';
import type { SubagentMark, TaskInfo } from './subagent-stream.ts';

export interface TaskRecord {
  id: string;
  title: string;
  command?: string;
  toolCallId?: string;
  outputFile?: string;
  canStop: boolean;
  state: BackgroundTaskState;
  summary?: string;
  exitCode?: number;
  startedAt: number;
  endedAt?: number;
}

export interface TaskRecords {
  see(update: SessionUpdate, mark: SubagentMark | null): void;
  takeChanged(): TaskRecord[];
}

const HIDDEN_KINDS = new Set(['monitor', 'turn', 'sparkV2Subagent']);
const FALLBACK_TITLE = 'Background task';

function commandOf(update: SessionUpdate): { id: string; command: string } | null {
  if (update.sessionUpdate !== 'tool_call' && update.sessionUpdate !== 'tool_call_update') {
    return null;
  }
  const command = objectFields(update.rawInput).command;
  return typeof command === 'string' && command.trim() !== ''
    ? { id: update.toolCallId, command: command.trim() }
    : null;
}

function withInfo(record: TaskRecord, info: TaskInfo, commands: Map<string, string>): TaskRecord {
  const toolCallId = info.toolCallId ?? record.toolCallId;
  const command = (toolCallId ? commands.get(toolCallId) : undefined) ?? record.command;
  const next: TaskRecord = {
    ...record,
    ...(info.description ? { title: info.description } : {}),
    ...(toolCallId ? { toolCallId } : {}),
    ...(command ? { command } : {}),
    ...(info.outputFile ? { outputFile: info.outputFile } : {}),
    ...(info.canStop !== undefined ? { canStop: info.canStop } : {}),
  };
  return next;
}

function ended(record: TaskRecord, info: TaskInfo | undefined, at: number): TaskRecord {
  const summary = info?.summary;
  const exitCode = exitCodeOf(summary);
  return {
    ...record,
    state: info?.state ?? 'completed',
    canStop: false,
    endedAt: at,
    ...(summary ? { summary } : {}),
    ...(exitCode !== undefined ? { exitCode } : {}),
  };
}

export function createTaskRecords(now: () => number = Date.now): TaskRecords {
  const records = new Map<string, TaskRecord>();
  const hidden = new Set<string>();
  const commands = new Map<string, string>();
  const shown = new Map<string, string>();

  const started = (id: string, name: string | undefined, info: TaskInfo): void => {
    if (records.has(id)) return;
    if (HIDDEN_KINDS.has(info.kind ?? '')) {
      hidden.add(id);
      return;
    }
    const base: TaskRecord = {
      id,
      title: name?.trim() || FALLBACK_TITLE,
      canStop: false,
      state: 'running',
      startedAt: now(),
    };
    records.set(id, withInfo(base, info, commands));
  };

  const change = (id: string, next: (record: TaskRecord) => TaskRecord): void => {
    const record = records.get(id);
    if (record) records.set(id, next(record));
  };

  const linkCommand = (update: SessionUpdate): void => {
    const call = commandOf(update);
    if (!call) return;
    commands.set(call.id, call.command);
    for (const record of records.values()) {
      if (record.toolCallId === call.id && record.command !== call.command) {
        records.set(record.id, { ...record, command: call.command });
      }
    }
  };

  return {
    see(update, mark) {
      linkCommand(update);
      if (!mark || hidden.has(mark.id)) return;
      if (mark.event === 'task_info') {
        change(mark.id, (record) => withInfo(record, mark.info, commands));
        return;
      }
      if (mark.event !== 'task' || mark.turn) return;
      if (!mark.ended) {
        started(mark.id, mark.name, mark.info ?? {});
        return;
      }
      if (!records.has(mark.id)) started(mark.id, mark.name, mark.info ?? {});
      change(mark.id, (record) =>
        record.state === 'running'
          ? ended(withInfo(record, mark.info ?? {}, commands), mark.info, now())
          : withInfo(record, mark.info ?? {}, commands),
      );
    },
    takeChanged() {
      const changed: TaskRecord[] = [];
      for (const record of records.values()) {
        const key = JSON.stringify(record);
        if (shown.get(record.id) === key) continue;
        shown.set(record.id, key);
        changed.push(record);
      }
      return changed;
    },
  };
}
