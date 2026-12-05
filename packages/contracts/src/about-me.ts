import { z } from 'zod';

export const ABOUT_ME_LINE_MAX_LENGTH = 200;
export const ABOUT_ME_MAX_CHARS = 1500;
export const ABOUT_ME_ACTIVITY = 'about_me';

export const aboutMeSourceSchema = z.enum(['chat', 'you']);
export type AboutMeSource = z.infer<typeof aboutMeSourceSchema>;

export const ABOUT_ME_TEXT_MAX_LENGTH = 4000;

const LIST_MARKER = /^(?:[-*+]|\d+\.)(?:\s+|$)/;
const HEADING = /^(#{1,3})\s+\S/;

export function aboutMeRows(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((row) => row.trim().replace(LIST_MARKER, '').trim())
    .filter((row) => row !== '');
}

export function aboutMeHeadingLevel(row: string): number {
  return HEADING.exec(row)?.[1]?.length ?? 0;
}

export function aboutMeUsedChars(rows: readonly string[]): number {
  return rows.reduce((sum, row) => sum + row.length, 0);
}

export const aboutMeLineSchema = z.object({
  id: z.uuid(),
  text: z.string(),
  kind: z.enum(['line', 'heading']),
  source: aboutMeSourceSchema,
  conversationId: z.uuid().nullable(),
  conversationTitle: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AboutMeLine = z.infer<typeof aboutMeLineSchema>;

export const aboutMeViewSchema = z.object({
  text: z.string(),
  lines: z.array(aboutMeLineSchema),
  usedChars: z.number().int().min(0),
  maxChars: z.number().int().min(0),
  sentChars: z.number().int().min(0),
});
export type AboutMeView = z.infer<typeof aboutMeViewSchema>;

export const saveAboutMeRequestSchema = z.object({
  text: z.string().max(ABOUT_ME_TEXT_MAX_LENGTH),
  base: z.string().max(ABOUT_ME_TEXT_MAX_LENGTH).optional(),
});

export type AboutMeRefusalReason = 'too_long' | 'secret' | 'duplicate' | 'full';

export const removeAboutMeLineQuerySchema = z.object({
  forget: z.enum(['true', 'false']).default('true'),
});

export const aboutMeActivitySchema = z.union([
  z.object({ lineId: z.uuid(), text: z.string() }),
  z.object({ full: z.literal(true) }),
]);
export type AboutMeActivity = z.infer<typeof aboutMeActivitySchema>;

export const aboutMeNoteSchema = z.object({ runId: z.uuid(), note: aboutMeActivitySchema });
export type AboutMeNote = z.infer<typeof aboutMeNoteSchema>;
