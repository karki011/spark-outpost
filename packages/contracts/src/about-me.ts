import { z } from 'zod';

export const ABOUT_ME_LINE_MAX_LENGTH = 200;
export const ABOUT_ME_MAX_CHARS = 1500;
export const ABOUT_ME_ACTIVITY = 'about_me';

export const aboutMeSourceSchema = z.enum(['chat', 'you']);
export type AboutMeSource = z.infer<typeof aboutMeSourceSchema>;

export const aboutMeTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(ABOUT_ME_LINE_MAX_LENGTH)
  .refine((text) => !/[\r\n]/.test(text), 'About me lines are a single line.');

export const aboutMeLineSchema = z.object({
  id: z.uuid(),
  text: z.string(),
  source: aboutMeSourceSchema,
  conversationId: z.uuid().nullable(),
  conversationTitle: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AboutMeLine = z.infer<typeof aboutMeLineSchema>;

export const aboutMeViewSchema = z.object({
  lines: z.array(aboutMeLineSchema),
  usedChars: z.number().int().min(0),
  maxChars: z.number().int().min(0),
  sentChars: z.number().int().min(0),
});
export type AboutMeView = z.infer<typeof aboutMeViewSchema>;

export const addAboutMeLineRequestSchema = z.object({ text: aboutMeTextSchema });
export type AddAboutMeLineRequest = z.infer<typeof addAboutMeLineRequestSchema>;

export const editAboutMeLineRequestSchema = z.object({ text: aboutMeTextSchema });
export type EditAboutMeLineRequest = z.infer<typeof editAboutMeLineRequestSchema>;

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
