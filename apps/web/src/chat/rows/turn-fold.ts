import { clockText } from '../status/status-text.ts';
import { groupSummary } from './group-summary.ts';
import type { GroupedItem, Row, TurnRowPart } from './turn-rows.ts';

function answerIndex(parts: readonly TurnRowPart[]): number {
  return parts.findLastIndex((part) => part.kind === 'text');
}

function answersSteer(parts: readonly TurnRowPart[], index: number): boolean {
  const firstSteer = parts.findIndex((part) => part.kind === 'steers' || part.kind === 'asks');
  return firstSteer >= 0 && index > firstSteer;
}

export function foldedPart(parts: readonly TurnRowPart[], index: number, open = false): boolean {
  const part = parts[index];
  if (part?.kind === 'rows') return true;
  if (part?.kind === 'cards') return open && index < answerIndex(parts);
  if (part?.kind !== 'text' || index === answerIndex(parts)) return false;
  return !answersSteer(parts, index);
}

export function canFold(parts: readonly TurnRowPart[]): boolean {
  return parts.some((_, index) => foldedPart(parts, index));
}

function groupedItems(row: Row): GroupedItem[] {
  if (row.kind === 'group') return row.items;
  if (row.kind === 'todo' || row.kind === 'pullReads') return [];
  return [row];
}

export function foldSummary(parts: readonly TurnRowPart[]): string {
  const rows = parts.flatMap((part) => (part.kind === 'rows' ? part.rows : []));
  const items = rows.flatMap(groupedItems);
  const reads = rows.reduce((n, row) => (row.kind === 'pullReads' ? n + row.reads.length : n), 0);
  const summary = groupSummary({ kind: 'group', key: 'fold', items, live: null });
  const activity = summary.charAt(0).toLowerCase() + summary.slice(1);
  const pulls = reads === 1 ? '1 PR read' : reads ? reads + ' PR reads' : '';
  return [activity, pulls].filter(Boolean).join(', ');
}

export function foldLead(seconds: number | null): string {
  return seconds ? `Worked for ${clockText(seconds * 1000)}` : 'Worked';
}
