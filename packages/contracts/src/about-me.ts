import { z } from 'zod';

export const ABOUT_ME_LINE_MAX_LENGTH = 200;
export const ABOUT_ME_MAX_CHARS = 1500;
export const ABOUT_ME_ACTIVITY = 'about_me';

export const aboutMeSourceSchema = z.enum(['chat', 'you', 'agent']);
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

export function memoryLineText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s.!?]+$/, '');
}

export function memoryLineKey(text: string): string {
  return memoryLineText(text).toLowerCase();
}

const UNSEEN_KINDS = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Cn}]/u;
const SELECTOR_ALONE = /(?<![\p{Extended_Pictographic}0-9#*])\uFE0F/u;
const UNSEEN_RANGES: readonly (readonly [number, number])[] = [
  [0x034f, 0x034f],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x2800, 0x2800],
  [0x3164, 0x3164],
  [0xfe00, 0xfe0e],
  [0xffa0, 0xffa0],
  [0xe0100, 0xe01ef],
];

function unseenPoint(char: string): boolean {
  const point = char.codePointAt(0) ?? 0;
  return UNSEEN_RANGES.some(([from, to]) => point >= from && point <= to);
}

export function hasHiddenText(text: string): boolean {
  return UNSEEN_KINDS.test(text) || SELECTOR_ALONE.test(text) || [...text].some(unseenPoint);
}

export function memorySameWordsKey(text: string): string {
  return memoryLineText(text)
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

export const NOT_A_PREFERENCE = '(?!(?:to|this|it|when|how|why|where)\\b)';

const LINE_PATTERNS: readonly RegExp[] = [
  new RegExp(`^(?:please\\s+)?remember(?:\\s+that)?\\s+${NOT_A_PREFERENCE}(.+)$`, 'i'),
  /^(?:please\s+)?keep in mind(?:\s+that)?\s+(.+)$/i,
  /^(i\s+prefer\s+.+)$/i,
  /^(call me\s+.+)$/i,
  /^(my\s+name\s+is\s+.+)$/i,
  /^from now on,?\s+(.+)$/i,
];

export function aboutMeLineFrom(message: string): string | null {
  const trimmed = message.trim();
  if (trimmed.includes('\n') || trimmed.endsWith('?')) return null;
  const said = memoryLineText(message);
  if (said === '') return null;
  for (const pattern of LINE_PATTERNS) {
    const match = pattern.exec(said);
    const line = match?.[1] ? memoryLineText(match[1]) : '';
    if (line !== '' && aboutMeHeadingLevel(line) === 0) {
      return line.slice(0, ABOUT_ME_LINE_MAX_LENGTH).trim();
    }
  }
  return null;
}

export function aboutMeUsedChars(rows: readonly string[]): number {
  return rows.reduce((sum, row) => sum + row.length, 0);
}

export const aboutMeLineSchema = z.object({
  id: z.uuid(),
  text: z.string(),
  kind: z.enum(['line', 'heading']),
  source: aboutMeSourceSchema.catch('you'),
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

export type AboutMeRefusalReason = 'too_long' | 'hidden' | 'secret' | 'duplicate' | 'full';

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
