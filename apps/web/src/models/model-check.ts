import { relativeTime } from '../ui/relative-time.ts';

export const CHECK_LABEL = 'Check for new models';
export const CHECKING_LABEL = 'Checking…';
export const CHECK_FAILED = 'Couldn’t check for new models. Try again.';
export const UP_TO_DATE = 'Model lists are up to date.';

export function checkedLine(checkedAt: string | null, now: number = Date.now()): string {
  if (!checkedAt) return 'Model list not checked yet';
  return `Model list checked ${relativeTime(checkedAt, now)}`;
}

function joinLabels(labels: readonly string[]): string {
  if (labels.length <= 2) return labels.join(' and ');
  return `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;
}

export function checkResult(failedLabels: readonly string[]): string {
  if (failedLabels.length === 0) return UP_TO_DATE;
  return `Couldn’t check ${joinLabels(failedLabels)}. Try again.`;
}
