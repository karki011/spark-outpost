import { z } from 'zod';

export const PROMPT_SENT_ACTIVITY = 'prompt_sent';
export const PROMPT_AGENT_CHARS = 80;

export const promptSentSchema = z.object({
  agent: z.string().trim().min(1).max(PROMPT_AGENT_CHARS),
});
export type PromptSent = z.infer<typeof promptSentSchema>;
