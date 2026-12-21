import { z } from 'zod';
import { threadResultSchema } from '@spark-outpost/contracts';

export const STATED_SUMMARY_MAX = 300;
export const STATED_SECTION_MAX = 4000;

const section = z.string().trim().min(1).max(STATED_SECTION_MAX);

export const statedResultShape = {
  outcome: threadResultSchema.describe(
    'done; partial; blocked (stopped, or needs the user); request_review (finished, a person should review it)',
  ),
  summary: z.string().trim().min(1).max(STATED_SUMMARY_MAX).describe('One line: the outcome.'),
  changed: section.optional(),
  proof: section.optional().describe('Each check you ran and its result, against Done when.'),
  risks: section.optional(),
  blockers: section.optional(),
  suggested: section
    .optional()
    .describe(
      'Separate pieces of work to ship on their own, one line each: "- Title: what it does".',
    ),
};

export const statedResultSchema = z.object(statedResultShape);
export type StatedResult = z.infer<typeof statedResultSchema>;

export function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
