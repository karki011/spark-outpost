import { createHash } from 'node:crypto';

export type TaskItemType = 'subagent' | 'terminal' | 'tool_call';

export interface TaskTarget {
  sessionId: string;
  type: TaskItemType;
  id: string;
}

const TYPES: ReadonlySet<string> = new Set(['subagent', 'terminal', 'tool_call']);
const AGENT_PREFIX = 'agent_';

export function taskIdOf({ sessionId, type, id }: TaskTarget): string {
  return Buffer.from(JSON.stringify([sessionId, type, id]), 'utf8').toString('base64url');
}

function identifiers(item: Readonly<Record<string, unknown>>): [string, string][] {
  return Object.entries(item)
    .filter((entry): entry is [string, string] => {
      const [key, value] = entry;
      return (key === 'id' || key.endsWith('Id')) && typeof value === 'string' && value !== '';
    })
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

export function opaqueTaskId(sessionId: string, item: Readonly<Record<string, unknown>>): string {
  const digest = createHash('sha256')
    .update(JSON.stringify([item.type ?? null, identifiers(item)]))
    .digest('base64url');
  return Buffer.from(JSON.stringify([sessionId, 'other', digest]), 'utf8').toString('base64url');
}

export function taskTargetOf(taskId: unknown): TaskTarget | null {
  if (typeof taskId !== 'string' || taskId.startsWith(AGENT_PREFIX)) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(taskId, 'base64url').toString('utf8'));
    if (!Array.isArray(parsed) || parsed.length !== 3) return null;
    const [sessionId, type, id] = parsed as unknown[];
    if (typeof sessionId !== 'string' || typeof id !== 'string' || !sessionId || !id) return null;
    if (typeof type !== 'string' || !TYPES.has(type)) return null;
    return { sessionId, type: type as TaskItemType, id };
  } catch {
    return null;
  }
}

export function subagentStopId(subagentId: string): string {
  return AGENT_PREFIX + Buffer.from(subagentId, 'utf8').toString('base64url');
}

export function stoppedSubagentOf(taskId: unknown): string | null {
  if (typeof taskId !== 'string' || !taskId.startsWith(AGENT_PREFIX)) return null;
  const id = Buffer.from(taskId.slice(AGENT_PREFIX.length), 'base64url').toString('utf8');
  return id === '' ? null : id;
}
