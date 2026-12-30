import { ALLOWED_REASONS } from '@spark-outpost/contracts';
import type { DecideOptions, RuledDecision } from './decide.ts';

export interface NeverAskDecision extends RuledDecision {
  skipped: string | null;
}

const UNNAMED_STOP = 'a card';

export function neverAskRecord(stopped: string | null): string {
  return `Never ask is on, so this ran without a card. Your rules alone: ${stopped ?? UNNAMED_STOP}`;
}

export function decideNeverAsking(
  options: DecideOptions,
  decideWith: (options: DecideOptions) => RuledDecision,
): NeverAskDecision {
  const ruled = decideWith(options);
  const context = options.sparkRules;
  const { decision } = ruled;
  if (decision.verdict !== 'allow' || !context?.withoutNeverAsk) return { ...ruled, skipped: null };
  const alone = decideWith({
    ...options,
    sparkRules: { rules: context.withoutNeverAsk, once: context.once },
  }).decision;
  if (alone.verdict === 'allow') return { ...ruled, skipped: null };
  return {
    decision: { ...decision, why: ALLOWED_REASONS.neverAsk },
    rule: ruled.rule,
    skipped: neverAskRecord(alone.reason),
  };
}
