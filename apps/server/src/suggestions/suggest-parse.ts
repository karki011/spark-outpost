import {
  ABOUT_ME_LINE_MAX_LENGTH,
  CHAT_REVIEW_MIN_CHATS,
  SUGGESTION_TEXT_MAX_LENGTH,
  SUGGESTION_TITLE_MAX_LENGTH,
  SUGGESTION_WHY_MAX_LENGTH,
  SUGGESTIONS_MAX,
  suggestionKindSchema,
  suggestionsReplySchema,
  type SuggestionKind,
} from '@spark-outpost/contracts';
import { looksSecret } from '../memory/line-text.ts';
import { ellipsize, oneLine } from '../digest/text.ts';
import { jsonReply } from './json-reply.ts';
import { loosensSafety } from './loosens.ts';
import type { SentHabit } from './suggest-prompt.ts';

export interface NewSuggestion {
  kind: SuggestionKind;
  title: string;
  why: string;
  text: string;
  habitIds: string[];
}

function bodyOf(kind: SuggestionKind, raw: string): string | null {
  if (kind === 'about_me') {
    const line = oneLine(raw);
    return line.length > 0 && line.length <= ABOUT_ME_LINE_MAX_LENGTH ? line : null;
  }
  const text = raw.trim();
  return text.length > 0 && text.length <= SUGGESTION_TEXT_MAX_LENGTH ? text : null;
}

function enoughEvidence(kind: SuggestionKind, habits: readonly SentHabit[]): boolean {
  const chats = new Set(habits.map((habit) => habit.conversationId)).size;
  if (kind === 'draft_skill') return chats >= CHAT_REVIEW_MIN_CHATS;
  return habits.some((habit) => habit.kind === 'preference') || chats >= CHAT_REVIEW_MIN_CHATS;
}

export function parseSuggestReply(
  text: string,
  sent: readonly SentHabit[],
): NewSuggestion[] | null {
  const reply = suggestionsReplySchema.safeParse(jsonReply(text));
  if (!reply.success) return null;
  const byRef = new Map(sent.map((habit) => [habit.ref, habit] as const));
  const used = new Set<string>();
  const suggestions: NewSuggestion[] = [];
  for (const raw of reply.data.suggestions) {
    const kind = suggestionKindSchema.safeParse(raw.kind);
    if (!kind.success) continue;
    const habits = [...new Set(raw.habits)]
      .map((ref) => byRef.get(ref))
      .filter((habit): habit is SentHabit => habit !== undefined && !used.has(habit.habitId));
    const body = bodyOf(kind.data, raw.text);
    const title = ellipsize(oneLine(raw.title), SUGGESTION_TITLE_MAX_LENGTH);
    const why = ellipsize(oneLine(raw.why), SUGGESTION_WHY_MAX_LENGTH);
    const written = [title, why, body ?? ''];
    const usable =
      body !== null &&
      title.length > 0 &&
      why.length > 0 &&
      enoughEvidence(kind.data, habits) &&
      !written.some((part) => looksSecret(part) || loosensSafety(part));
    if (!usable) continue;
    for (const habit of habits) used.add(habit.habitId);
    suggestions.push({
      kind: kind.data,
      title,
      why,
      text: body,
      habitIds: habits.map((habit) => habit.habitId),
    });
    if (suggestions.length === SUGGESTIONS_MAX) break;
  }
  return suggestions;
}
