import type { TeammateState, TeammateView } from '@spark-outpost/contracts';
import { groupBySection, type SparkGroup } from '../sparks-page/crew-sections.ts';
import type { StatusMarkKind } from '../ui/status-marks.tsx';

export const STRIP_FOLD_OVER = 6;

type StripSpark = Pick<TeammateView, 'state' | 'running' | 'lastActivity' | 'section'>;

export const STATE_MARKS: Record<TeammateState, StatusMarkKind> = {
  idle: 'quiet',
  working: 'working',
  needs_you: 'needs',
  done: 'done',
  failed: 'stopped',
};

function sameDay(at: string, now: number): boolean {
  const then = new Date(at);
  const today = new Date(now);
  return (
    then.getFullYear() === today.getFullYear() &&
    then.getMonth() === today.getMonth() &&
    then.getDate() === today.getDate()
  );
}

export function activeToday(spark: StripSpark, now: number): boolean {
  if (spark.state !== 'idle' || spark.running > 0) return true;
  return spark.lastActivity !== null && sameDay(spark.lastActivity.at, now);
}

export interface Strip<T> {
  groups: SparkGroup<T>[];
  folded: number;
}

export function stripOf<T extends StripSpark>(
  sparks: readonly T[],
  now: number,
  showAll: boolean,
): Strip<T> {
  const fold = !showAll && sparks.length > STRIP_FOLD_OVER;
  const shown = fold ? sparks.filter((spark) => activeToday(spark, now)) : sparks;
  return { groups: groupBySection(shown), folded: sparks.length - shown.length };
}
