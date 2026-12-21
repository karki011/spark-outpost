import type { ApprovalStatus } from '@spark-outpost/contracts';
import type { Decision } from '../approvals/decide.ts';
import { NOTE_HEADING } from './member-inbox.ts';

export const REVIEW_NEVER_WAITS = 'A review never waits on a card.';
export const UNATTENDED_NEVER_WAITS =
  'A workflow run started by a schedule or a trigger never waits on a card.';

export function neverWaits(decision: Decision, refusal: string): Decision {
  if (decision.verdict !== 'ask') return decision;
  const why = decision.reason ? ` It would have asked: ${decision.reason}` : '';
  return { verdict: 'reject', reason: `${refusal}${why}` };
}

interface NoWaitFacts {
  readsOnly?: boolean;
  unattended?: boolean;
}

export function noWaitRefusal(facts: NoWaitFacts): string | null {
  if (facts.readsOnly) return REVIEW_NEVER_WAITS;
  return facts.unattended ? UNATTENDED_NEVER_WAITS : null;
}

const DENIAL_STREAK = 3;
export const DENIAL_STREAK_NOTE = [
  NOTE_HEADING,
  'The user has refused your last three requests in a row. Stop trying variations of the same action. Explain what you were trying to do and why, or ask the user how they want to go on.',
].join('\n');

export function nextDenialStreak(count: number, status: ApprovalStatus): number {
  if (status === 'allowed') return 0;
  if (status === 'denied' || status === 'expired') return count + 1;
  return count;
}

export function denialStreak(steer: (note: string) => Promise<unknown>) {
  let count = 0;
  return (status: ApprovalStatus) => {
    count = nextDenialStreak(count, status);
    if (count !== DENIAL_STREAK) return;
    void steer(DENIAL_STREAK_NOTE).catch((error: unknown) =>
      console.error('Could not steer the denial note to the agent', error),
    );
  };
}
