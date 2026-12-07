import type { ChatOutcome, ChatSuggestion, ChatSuggestionsState } from '@spark-outpost/contracts';
import { plural, usd } from './analytics-model.ts';

const OUTCOME_WORDS: Record<ChatOutcome, string> = {
  completed: 'finished',
  partial: 'partly finished',
  blocked: 'blocked',
  failed: 'failed',
  unresolved: 'left open',
  unclear: 'unclear',
};

export const KIND_LABELS: Record<ChatSuggestion['kind'], string> = {
  draft_skill: 'Skill',
  about_me: 'About me',
};

export function readLine(state: ChatSuggestionsState): string {
  if (state.running) return 'Reading your chats…';
  if (state.reviewed === 0 && state.waiting === 0) {
    return 'No chats to read yet. Spark reads a chat once it has been quiet for two hours.';
  }
  const read = `Spark has read ${plural(state.reviewed, 'chat')} from the last 14 days.`;
  return state.waiting > 0 ? `${read} ${plural(state.waiting, 'more', 'more')} to read.` : read;
}

export function outcomeLine(state: ChatSuggestionsState): string | null {
  if (state.outcomes.length === 0) return null;
  const parts = state.outcomes.map((entry) => `${entry.chats} ${OUTCOME_WORDS[entry.outcome]}`);
  return `How they ended: ${parts.join(', ')}.`;
}

export function evidence(suggestion: ChatSuggestion): string {
  const messages = plural(suggestion.habits, 'message');
  return `From ${messages} you typed in ${plural(suggestion.chats.length, 'chat')}.`;
}

export function costLine(state: ChatSuggestionsState, provider: string | null): string | null {
  if (!state.lastRun) return null;
  const model = state.lastRun.modelLabel ?? provider ?? 'your default provider';
  const cost = state.weekCostUsd === null ? '' : ` · ${usd(state.weekCostUsd)} in the last 7 days`;
  return `Written by ${model}${cost}`;
}

export function skillChatDraft(suggestion: ChatSuggestion): string {
  return [
    `Write an agent skill called "${suggestion.title}" from the draft below and save it where my agents will find it. Show me the file before you change anything else.`,
    '',
    suggestion.text,
  ].join('\n');
}

const RUNNING_CHECK_MS = 5_000;

export function nextCheckMs(
  state: ChatSuggestionsState | undefined,
  now = Date.now(),
): number | false {
  if (!state?.enabled) return false;
  if (state.running) return RUNNING_CHECK_MS;
  if (!state.refreshableAt) return false;
  return Math.max(new Date(state.refreshableAt).getTime() - now, 0) + 1_000;
}
