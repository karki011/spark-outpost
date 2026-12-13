import { z } from 'zod';
import { chatRefSchema } from './chat-ref.ts';

export const SUGGESTED_THREADS = 'Suggested threads';
export const SUGGESTION_TITLE_MAX = 100;
export const SUGGESTION_LINE_MAX = 300;
export const THREAD_SUGGESTIONS_MAX = 5;
export const SUGGESTION_FOOTER =
  "Written by that thread's agent, not checked by Spark. A thread can't start threads, so it suggests them here.";

export const suggestedThreadSchema = z.object({
  title: z.string(),
  line: z.string(),
});
export type SuggestedThread = z.infer<typeof suggestedThreadSchema>;

export const threadSuggestionSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  line: z.string(),
  startedAt: z.string().nullable(),
  startedBy: z.enum(['user', 'agent']).nullable(),
  thread: chatRefSchema.nullable(),
});
export type ThreadSuggestion = z.infer<typeof threadSuggestionSchema>;

export const startSuggestionResponseSchema = z.object({
  suggestion: threadSuggestionSchema,
  already: z.boolean(),
  notStarted: z.string().nullable(),
});
export type StartSuggestionResponse = z.infer<typeof startSuggestionResponseSchema>;

export function suggestionsStartedLine(started: number): string {
  const noun = started === 1 ? 'thread' : 'threads';
  return `Camp conversation started ${started} ${noun} from this suggestion`;
}

export function suggestionStartedWords(suggestion: Pick<ThreadSuggestion, 'startedBy'>): string {
  return suggestion.startedBy === 'agent' ? 'Started by the camp conversation' : 'Started';
}
