import type { GithubInboxItem } from '@spark-outpost/contracts';
import { rowLabel } from './review/review-model.ts';

export interface RowSignals {
  attention: { tone: 'bad' | 'warn'; text: string } | null;
  quiet: string[];
}

function sentence(words: readonly string[]): string {
  const text = words.join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function failingWord(item: GithubInboxItem): string | null {
  if (item.failingChecks > 0) return `${item.failingChecks} failing`;
  return item.checks === 'failing' ? 'checks failing' : null;
}

export function rowSignals(item: GithubInboxItem): RowSignals {
  const failing = failingWord(item);
  const reviewFailed = item.review?.state === 'failed';
  const needs = [
    failing,
    item.conflict ? 'conflict' : null,
    item.changesRequested ? 'changes requested' : null,
    reviewFailed ? 'review failed' : null,
  ].filter((word): word is string => word !== null);
  const bad = failing !== null || item.changesRequested;
  const review = reviewFailed ? null : rowLabel(item.review);
  const quiet = [
    item.checks === 'pending' && failing === null ? 'Checks running' : null,
    review?.word ?? null,
    item.draft ? 'Draft' : null,
  ].filter((word): word is string => word !== null);
  return {
    attention: needs.length > 0 ? { tone: bad ? 'bad' : 'warn', text: sentence(needs) } : null,
    quiet,
  };
}

export type ChecksTone = 'bad' | 'busy' | 'good';

export function checksTone(item: GithubInboxItem): ChecksTone | null {
  if (item.checks === 'failing' || item.failingChecks > 0) return 'bad';
  if (item.checks === 'pending') return 'busy';
  if (item.checks === 'passing') return 'good';
  return null;
}

export function firstLine(text: string): string {
  const line = text
    .split('\n')
    .map((part) => part.replace(/^\s*(?:#{1,6}\s+|>+(?:\s+|$)|[-*+]\s+)*/, '').trim())
    .find((part) => part.length > 0);
  return line ?? '';
}
