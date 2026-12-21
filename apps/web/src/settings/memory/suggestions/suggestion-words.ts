import type {
  MemoryCommandResult,
  MemorySuggestion,
  MemorySuggestionsState,
} from '@spark-outpost/contracts';
import {
  FORGOTTEN_LINE,
  SECRET_LINE,
  SPARK_GONE,
  fullWords,
  lineProblemWords,
} from '../../../memory/memory-words.ts';
import { countLabel } from '../../../ui/count-label.ts';

export const SUGGEST_LABEL = 'Suggest things to remember';
export const SUGGEST_HINT =
  'About once a day, while no chat is working, Spark reads chats you typed in after turning this on and suggests lines for About me or for a Spark. It sends shortened excerpts, with secrets hidden, to your default AI provider. Nothing is saved until you accept it.';
export const NEEDS_HISTORY = 'Turn on Learn from past chats to use this.';
export const NO_SUGGESTIONS = 'No suggestions right now.';

export function conflictWords(suggestion: MemorySuggestion): string | null {
  return suggestion.conflict === 'suggestion' ? 'This goes against another suggestion.' : null;
}

export function replacesWords(suggestion: MemorySuggestion): string | null {
  return suggestion.replaces ? `Updates your line “${suggestion.replaces.text}”` : null;
}

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function statusLine(state: MemorySuggestionsState): string {
  if (state.reviewing) {
    if (state.waitingOn === 'paused') return 'Waiting: Spark is paused.';
    if (state.waitingOn === 'no_provider') return 'Waiting: no AI provider is connected.';
    if (state.waitingOn === 'busy') return 'Waiting until no chat is working.';
    return 'Reading chats…';
  }
  if (!state.lastReviewedAt) return 'Spark has not looked yet.';
  const read = countLabel(state.chatsReadToday, 'chat');
  return `Last looked ${WHEN.format(new Date(state.lastReviewedAt))} · ${read} read today.`;
}

export function listTitle(state: MemorySuggestionsState): string {
  return `Suggestions (${state.suggestions.length})`;
}

export function offeredUntil(suggestion: MemorySuggestion): string {
  return `Offered until ${DAY.format(new Date(suggestion.expiresAt))}`;
}

export function setAsideLine(count: number): string {
  return `${countLabel(count, 'suggestion')} set aside and not offered again.`;
}

export function notSavedWords(result: MemoryCommandResult): string | null {
  const { outcome, reason, target } = result;
  if (outcome === 'added' || outcome === 'updated' || outcome === 'duplicate') return null;
  if (outcome === 'full') return fullWords(target);
  if (outcome === 'secret') return SECRET_LINE;
  if (outcome === 'forgotten') return FORGOTTEN_LINE;
  if (outcome === 'target_mismatch' || reason === 'renamed' || reason === 'missing') {
    return SPARK_GONE;
  }
  return lineProblemWords(reason);
}
