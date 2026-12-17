import type { PlanEntry } from '@spark-outpost/contracts';

const PLAN_ENTRY_MAX = 2000;
const PLAN_ENTRIES_MAX = 200;

export function planEntries(entries: readonly PlanEntry[]): PlanEntry[] {
  return entries.slice(0, PLAN_ENTRIES_MAX).flatMap((entry) => {
    const content = entry.content.trim().slice(0, PLAN_ENTRY_MAX);
    return content ? [{ content, priority: entry.priority, status: entry.status }] : [];
  });
}
