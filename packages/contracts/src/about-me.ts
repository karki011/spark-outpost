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
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!?]+$/, '');
}

export function memoryLineKey(text: string): string {
  return memoryLineText(text).toLowerCase();
}

const UNSEEN_KINDS = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Cn}]/u;
const SEEN_FORMAT_RANGES: readonly (readonly [number, number])[] = [
  [0x0600, 0x0605],
  [0x06dd, 0x06dd],
  [0x070f, 0x070f],
  [0x0890, 0x0891],
  [0x08e2, 0x08e2],
  [0x110bd, 0x110bd],
  [0x110cd, 0x110cd],
];
const UNSEEN_RANGES: readonly (readonly [number, number])[] = [
  [0x034f, 0x034f],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x2028, 0x2029],
  [0x2800, 0x2800],
  [0x3164, 0x3164],
  [0xfe00, 0xfe0e],
  [0xffa0, 0xffa0],
  [0xfffc, 0xfffc],
  [0x16fe4, 0x16fe4],
  [0x1d159, 0x1d159],
  [0xe0100, 0xe01ef],
];
const JOINER = '\u200D';
const NON_JOINER = '\u200C';
const EMOJI_SELECTOR = '\uFE0F';
const KEYCAP = '\u20E3';
const TEXT_STYLE_EMOJI = /^(?!\p{Emoji_Presentation})\p{Emoji}$/u;
const KEYCAP_BASE = /^[0-9#*]$/;
const WHOLE_EMOJI = new RegExp('\\p{RGI_Emoji}', 'gv');
const JOINERS_MAX = 4;
const TAG_CHARACTERS = /[\u{E0000}-\u{E007F}]/u;
const LETTER_OR_MARK = /[\p{L}\p{M}]/u;
const JOINING_SCRIPTS: readonly RegExp[] = [
  /\p{Script=Arabic}/u,
  /\p{Script=Devanagari}/u,
  /\p{Script=Bengali}/u,
  /\p{Script=Gurmukhi}/u,
  /\p{Script=Gujarati}/u,
  /\p{Script=Oriya}/u,
  /\p{Script=Tamil}/u,
  /\p{Script=Telugu}/u,
  /\p{Script=Kannada}/u,
  /\p{Script=Malayalam}/u,
  /\p{Script=Sinhala}/u,
  /\p{Script=Mongolian}/u,
];

function within(ranges: readonly (readonly [number, number])[], char: string): boolean {
  const point = char.codePointAt(0) ?? 0;
  return ranges.some(([from, to]) => point >= from && point <= to);
}

function joinsOneScript(before: string | undefined, after: string | undefined): boolean {
  if (!before || !after || !LETTER_OR_MARK.test(before) || !LETTER_OR_MARK.test(after)) {
    return false;
  }
  return JOINING_SCRIPTS.some((script) => script.test(before) && script.test(after));
}

function selectsEmoji(chars: readonly string[], at: number): boolean {
  const before = chars[at - 1] ?? '';
  if (KEYCAP_BASE.test(before)) return chars[at + 1] === KEYCAP;
  return TEXT_STYLE_EMOJI.test(before);
}

function unseen(chars: readonly string[], at: number): boolean {
  const char = chars[at] ?? '';
  if (char === JOINER || char === NON_JOINER) return !joinsOneScript(chars[at - 1], chars[at + 1]);
  if (char === EMOJI_SELECTOR) return !selectsEmoji(chars, at);
  if (within(SEEN_FORMAT_RANGES, char)) return false;
  return UNSEEN_KINDS.test(char) || within(UNSEEN_RANGES, char);
}

function outsideEmoji(text: string): string[] {
  return [...text.replace(WHOLE_EMOJI, '\u{1F600}')];
}

export function hasHiddenText(text: string): boolean {
  if (TAG_CHARACTERS.test(text)) return true;
  const chars = outsideEmoji(text);
  const joiners = chars.filter((char) => char === JOINER || char === NON_JOINER).length;
  return joiners > JOINERS_MAX || chars.some((_, at) => unseen(chars, at));
}

export function spacedLine(text: string): string {
  return text.replace(/[\t\p{Zs}]+/gu, ' ');
}

const QUOTE_OR_BRACKET =
  /(?<![\p{L}\p{N}])[\p{Pi}\p{Pf}\p{Ps}\p{Pe}'"]|[\p{Pi}\p{Pf}\p{Ps}\p{Pe}'"](?![\p{L}\p{N}])/gu;
const CLOSING_MARKS = /[.,;:!?\u3001\u3002\u060C]+(?=\s|$)/gu;
const LONE_MARKS = /^[-\u2013\u2014\u2022\u00B7*/~|.]+$/u;

export function memorySameWordsKey(text: string): string {
  return memoryLineText(text)
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFKC')
    .replace(QUOTE_OR_BRACKET, '')
    .replace(CLOSING_MARKS, '')
    .split(/\s+/)
    .filter((word) => word !== '' && !LONE_MARKS.test(word))
    .join(' ');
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
