import { z } from 'zod';

export const PHRASES_LIMIT = 300;
export const PHRASE_MAX_LENGTH = 300;

export const phrasesQuerySchema = z.object({ conversationId: z.uuid() });

export const phraseSchema = z.object({
  text: z.string().min(1).max(PHRASE_MAX_LENGTH),
  count: z.number().int().positive(),
});

export const phrasesResponseSchema = z.object({ phrases: z.array(phraseSchema) });

export type Phrase = z.infer<typeof phraseSchema>;
export type PhrasesResponse = z.infer<typeof phrasesResponseSchema>;
