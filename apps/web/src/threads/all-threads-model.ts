import {
  THREAD_GROUP_ORDER,
  THREAD_STATUS_WORDS,
  type CampThreadRow,
  type ThreadStatus,
} from '@spark-outpost/contracts';
import { AGENT_DEFAULT } from '../chat/composer/model-options.ts';
import { onAgentDefaultName } from '../chat/composer/shown-model.ts';
import type { ModelNamer } from '../tasks/model-names.ts';

export interface CampThreadGroup {
  status: ThreadStatus;
  label: string;
  rows: CampThreadRow[];
}

export function campThreadGroups(rows: readonly CampThreadRow[]): CampThreadGroup[] {
  return THREAD_GROUP_ORDER.flatMap((status) => {
    const shown = rows.filter((row) => row.status === status);
    return shown.length > 0 ? [{ status, label: THREAD_STATUS_WORDS[status], rows: shown }] : [];
  });
}

export function countBy<K extends string>(
  rows: readonly CampThreadRow[],
  key: (row: CampThreadRow) => K,
): Map<K, number> {
  const counts = new Map<K, number>();
  for (const row of rows) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1);
  return counts;
}

export function chatCountText(count: number): string {
  return count === 1 ? '1 chat' : `${count} chats`;
}

export function threadModelText(
  row: Pick<CampThreadRow, 'provider' | 'model' | 'ranModel'>,
  modelName: ModelNamer,
): string {
  if (!row.provider) return '—';
  if (row.model !== null && row.model !== AGENT_DEFAULT) return modelName(row.provider, row.model);
  return onAgentDefaultName(row.ranModel ? modelName(row.provider, row.ranModel) : null);
}

export function lookoutSummary(counts: ReadonlyMap<string, number>): string {
  const needs = counts.get('needs_you') ?? 0;
  const working = counts.get('working') ?? 0;
  const review = counts.get('ready_for_review') ?? 0;
  const held = counts.get('held') ?? 0;
  const facts = [
    needs && `${needs} ${needs === 1 ? 'needs' : 'need'} you`,
    working && `${working} working`,
    review && `${review} ready for review`,
    held && `${held} held`,
  ];
  return facts.filter(Boolean).join(' · ') || 'All quiet.';
}
