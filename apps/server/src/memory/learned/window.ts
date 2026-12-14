import {
  MEMORY_LEARNED_CAMPS,
  MEMORY_LEARNED_DAYS,
  MEMORY_LEARNED_EVIDENCE_MAX,
  MEMORY_LEARNED_REQUESTS,
  MEMORY_LEARNED_SCOPE_CHARS,
  MEMORY_LEARNED_SCOPE_LINES,
  MEMORY_LEARNED_WORKSPACE_LINES,
} from '@spark-outpost/contracts';

export interface Pointer {
  messageId: string;
  projectId: string | null;
  typedAt: Date;
  typedDay: string;
  textHash: string;
}

export interface Spread {
  requests: number;
  days: number;
  camps: number;
}

export function spreadOf(pointers: readonly Pointer[]): Spread {
  const camps = pointers.flatMap((pointer) => (pointer.projectId ? [pointer.projectId] : []));
  return {
    requests: pointers.length,
    days: new Set(pointers.map((pointer) => pointer.typedDay)).size,
    camps: new Set(camps).size,
  };
}

export function qualifies(pointers: readonly Pointer[], global: boolean): boolean {
  const spread = spreadOf(pointers);
  if (spread.requests < MEMORY_LEARNED_REQUESTS || spread.days < MEMORY_LEARNED_DAYS) return false;
  return !global || spread.camps >= MEMORY_LEARNED_CAMPS;
}

export type Cited = { add: false } | { add: true; drop: Pointer | null };

function repeats(kept: readonly Pointer[], next: Pointer): boolean {
  return kept.some(
    (pointer) =>
      pointer.messageId === next.messageId ||
      (pointer.textHash === next.textHash && pointer.typedDay === next.typedDay),
  );
}

export function cite(kept: readonly Pointer[], next: Pointer): Cited {
  if (repeats(kept, next)) return { add: false };
  if (kept.length < MEMORY_LEARNED_EVIDENCE_MAX) return { add: true, drop: null };
  const all = [...kept, next].sort((one, other) => one.typedAt.getTime() - other.typedAt.getTime());
  const whole = spreadOf(all);
  const needed = {
    days: Math.min(MEMORY_LEARNED_DAYS, whole.days),
    camps: Math.min(MEMORY_LEARNED_CAMPS, whole.camps),
  };
  const drop = all.find((pointer) => {
    const left = spreadOf(all.filter((other) => other !== pointer));
    return left.days >= needed.days && left.camps >= needed.camps;
  });
  if (!drop || drop === next) return { add: false };
  return { add: true, drop };
}

export interface Used {
  scopeLines: number;
  scopeChars: number;
  workspaceLines: number;
}

export function hasRoom(used: Used, line: string): boolean {
  if (used.workspaceLines >= MEMORY_LEARNED_WORKSPACE_LINES) return false;
  if (used.scopeLines >= MEMORY_LEARNED_SCOPE_LINES) return false;
  return used.scopeChars + line.length <= MEMORY_LEARNED_SCOPE_CHARS;
}
