import { z } from 'zod';
import {
  MEMORY_COMMAND_TEXT_MAX_LENGTH,
  editSparkMemoryOutcomeSchema,
  memoryCommandResultSchema,
  memoryLineProblemSchema,
} from './spark-memory.ts';
import { campSectionSchema, type CampSection } from './camp-section.ts';
import { suggestedLineSchema } from './memory-suggested.ts';

const kind = z.enum(['manager', 'test', 'lint', 'typecheck', 'build']);
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const lesson = z.object({
  kind,
  fingerprint,
  text: z.string().min(1).max(200),
  evidence: z.string().min(1).max(200),
});
export type CampLessonKind = z.infer<typeof kind>;
export type CampLesson = z.infer<typeof lesson>;

const campSentenceSchema = z.object({ section: campSectionSchema, text: z.string() });

export const campMemoryListSchema = z.object({
  camps: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      lines: z.number().int().min(0),
      preview: z.array(campSentenceSchema),
      suggested: z.number().int().min(0),
      changedAt: z.string().nullable(),
    }),
  ),
});
export type CampMemoryList = z.infer<typeof campMemoryListSchema>;

export const campMemoryLineSchema = campSentenceSchema.extend({
  id: z.uuid(),
  source: z.enum(['chat', 'user', 'project', 'agent']).catch('user'),
  conversationId: z.uuid().nullable(),
  conversationTitle: z.string().nullable(),
  revision: z.number().int().min(1),
  held: z.boolean(),
  paused: z.boolean(),
  createdAt: z.string(),
});
export type CampMemoryLine = z.infer<typeof campMemoryLineSchema>;

export const campBriefingSchema = z.object({
  campId: z.uuid(),
  name: z.string(),
  lines: z.array(campMemoryLineSchema),
  found: z.array(lesson),
  suggested: z.array(suggestedLineSchema),
  usedChars: z.number().int().min(0),
  maxChars: z.number().int().min(0),
  maxLines: z.number().int().min(0),
  lineMaxLength: z.number().int().min(0),
  aboutMe: z.number().int().min(0),
});
export type CampBriefing = z.infer<typeof campBriefingSchema>;

export const addCampMemoryRequestSchema = z.strictObject({
  operationId: z.uuid(),
  section: campSectionSchema,
  text: z.string().max(MEMORY_COMMAND_TEXT_MAX_LENGTH),
});
export type AddCampMemoryRequest = z.infer<typeof addCampMemoryRequestSchema>;

export const addCampMemoryResponseSchema = z.object({
  result: memoryCommandResultSchema,
  view: campBriefingSchema,
});
export type AddCampMemoryResponse = z.infer<typeof addCampMemoryResponseSchema>;

export const editCampMemoryRequestSchema = z.strictObject({
  section: campSectionSchema,
  text: z.string().max(MEMORY_COMMAND_TEXT_MAX_LENGTH),
  revision: z.number().int().min(1),
});
export type EditCampMemoryRequest = z.infer<typeof editCampMemoryRequestSchema>;

export const editCampMemoryResponseSchema = z.object({
  outcome: editSparkMemoryOutcomeSchema,
  reason: memoryLineProblemSchema.nullable(),
  revision: z.number().int().positive().nullable(),
  view: campBriefingSchema,
});
export type EditCampMemoryResponse = z.infer<typeof editCampMemoryResponseSchema>;

export const campFoundChoiceSchema = z.strictObject({
  action: z.enum(['add', 'dismiss']),
  kind,
  fingerprint,
});
export type CampFoundChoice = z.infer<typeof campFoundChoiceSchema>;

export interface CampMemoryBrief {
  campId: string;
  name: string;
  lines: readonly { section: CampSection; text: string }[];
  kinds: readonly CampLessonKind[];
}
