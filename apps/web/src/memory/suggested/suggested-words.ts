import type { MemoryCommandResult } from '@spark-outpost/contracts';
import { countLabel } from '../../ui/count-label.ts';
import {
  CAMP_GONE,
  FORGOTTEN_LINE,
  SECRET_LINE,
  fullWords,
  lineProblemWords,
} from '../memory-words.ts';

export const NOT_TOLD = 'Agents are not told this until you keep it.';
export const READ_OUTSIDE =
  'Before suggesting this, the chat read or used something outside this camp’s files, such as a web page, a ticket, another chat or another app.';

export function waitingWords(count: number): string {
  return `${countLabel(count, 'suggested sentence')} ${count === 1 ? 'is' : 'are'} waiting. Select one to keep or dismiss it.`;
}

export function notKeptWords(result: MemoryCommandResult): string | null {
  const { outcome, reason, target } = result;
  if (outcome === 'added' || outcome === 'duplicate' || outcome === 'updated') return null;
  if (outcome === 'full') return fullWords(target);
  if (outcome === 'secret') return SECRET_LINE;
  if (outcome === 'forgotten') return FORGOTTEN_LINE;
  if (outcome === 'target_mismatch') return CAMP_GONE;
  return lineProblemWords(reason);
}
