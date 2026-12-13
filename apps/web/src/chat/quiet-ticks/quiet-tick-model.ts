import type { QuietTick, Run } from '@spark-outpost/contracts';
import { clock } from '../../calendar/calendar-format.ts';

interface TurnLike {
  run: Pick<Run, 'id' | 'quietTick' | 'createdAt' | 'finishedAt'>;
}

export type ThreadBlock<T extends TurnLike> =
  { kind: 'turns'; turns: T[] } | { kind: 'quiet'; tick: QuietTick; turns: T[] };

function quietTickOf<T extends TurnLike>(block: readonly T[]): QuietTick | null {
  return block.length === 1 ? (block[0]!.run.quietTick ?? null) : null;
}

export function foldQuietTicks<T extends TurnLike>(blocks: readonly T[][]): ThreadBlock<T>[] {
  const folded: ThreadBlock<T>[] = [];
  for (const block of blocks) {
    const tick = quietTickOf(block);
    const last = folded.at(-1);
    if (tick && last?.kind === 'quiet' && last.tick.workflowId === tick.workflowId) {
      last.turns.push(block[0]!);
      last.tick = tick;
    } else if (tick) {
      folded.push({ kind: 'quiet', tick, turns: [block[0]!] });
    } else {
      folded.push({ kind: 'turns', turns: [...block] });
    }
  }
  return folded.map((entry) =>
    entry.kind === 'quiet' && entry.turns.length < 2
      ? { kind: 'turns', turns: entry.turns }
      : entry,
  );
}

export function quietTicksLine(name: string, count: number, lastAt: number): string {
  return `${name} checked ${count} times, found nothing · last at ${clock(lastAt)}`;
}

export function tickLine(at: number): string {
  return `Found nothing at ${clock(at)}`;
}

export function tickTime(run: Pick<Run, 'createdAt' | 'finishedAt'>): number {
  return Date.parse(run.finishedAt ?? run.createdAt);
}
