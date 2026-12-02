import type { GithubInboxItem, GithubReviewState } from '@spark-outpost/contracts';
import type { GlyphName } from '../tickets/ticket-icons.tsx';
import { rowLabel } from './review/review-model.ts';

export interface RowStatus {
  tone: 'warn' | 'bad' | 'good' | 'busy' | 'quiet';
  glyph: GlyphName;
  word: string;
}

const REVIEW_TONE: Record<GithubReviewState, RowStatus['tone']> = {
  queued: 'busy',
  running: 'busy',
  done: 'good',
  failed: 'warn',
  stopped: 'quiet',
};

export function rowStatus(item: GithubInboxItem): RowStatus | null {
  if (item.conflict) return { tone: 'warn', glyph: 'warn', word: 'Conflict' };
  if (item.changesRequested) return { tone: 'bad', glyph: 'warn', word: 'Changes requested' };
  const review = rowLabel(item.review);
  if (review && item.review) return { tone: REVIEW_TONE[item.review.state], ...review };
  if (item.draft) return { tone: 'quiet', glyph: 'pr-draft', word: 'Draft' };
  return null;
}

export type ChecksTone = 'bad' | 'busy' | 'good';

export const CHECKS_WORD: Record<ChecksTone, string> = {
  bad: 'Failing',
  busy: 'Running',
  good: 'Passing',
};

export function checksTone(item: GithubInboxItem): ChecksTone | null {
  if (item.checks === 'failing' || item.failingChecks > 0) return 'bad';
  if (item.checks === 'pending') return 'busy';
  if (item.checks === 'passing') return 'good';
  return null;
}

export function shortNames(list: readonly string[], shown = 2): string {
  if (list.length === 0) return 'No one';
  const rest = list.length - shown;
  const head = list.slice(0, shown).join(', ');
  return rest > 0 ? `${head} +${rest}` : head;
}

export function firstLine(text: string): string {
  const line = text
    .split('\n')
    .map((part) => part.replace(/^\s*(?:#{1,6}\s+|>+(?:\s+|$)|[-*+]\s+)*/, '').trim())
    .find((part) => part.length > 0);
  return line ?? '';
}
