import { z } from 'zod';
import { isLoopbackHost } from './custom-endpoint.ts';
import { parseUrl } from './url.ts';

export const SHARE_URL_ENV = 'SPARK_SHARE_URL';
export const ARTIFACT_SHARE_DAYS = [1, 7] as const;
export const ARTIFACT_SHARE_DEFAULT_DAYS = 7;
export const ARTIFACT_SHARE_HOSTED_DAYS = [1] as const;
export const ARTIFACT_SHARE_SERVICE_PATH = '/v1/service';
export const ARTIFACT_SHARE_SERVICE_NAME = 'spark-share';
export const ARTIFACT_SHARE_UPLOAD_KEY_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export const artifactShareServiceSchema = z.enum(['own', 'hosted']);
export type ArtifactShareService = z.infer<typeof artifactShareServiceSchema>;

export const shareServiceInfoSchema = z.object({
  service: z.literal(ARTIFACT_SHARE_SERVICE_NAME),
  maxDays: z.number().int().min(1).max(7),
  uploadKey: z.enum(['required', 'none']),
});
export type ShareServiceInfo = z.infer<typeof shareServiceInfoSchema>;
export const ARTIFACT_SHARE_PASSCODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ARTIFACT_SHARE_PASSCODE_LENGTH = 8;
export const ARTIFACT_SHARE_ID_BYTES = 16;
export const ARTIFACT_SHARE_ID_DOMAIN = 'spark-share-id:';
export const ARTIFACT_SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
export const ARTIFACT_SHARE_DELETE_TOKEN_BYTES = 32;
export const ARTIFACT_SHARE_DELETE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const ARTIFACT_SHARE_FINAL_HEADER = 'x-share-final';

export function shareServiceOrigin(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '') return null;
  const url = parseUrl(trimmed);
  if (!url || url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== '/' && url.pathname !== '') return null;
  if (url.protocol === 'https:') return url.origin;
  if (url.protocol === 'http:' && isLoopbackHost(url.hostname)) return url.origin;
  return null;
}

export function displayPasscode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export const artifactShareDaysSchema = z.literal(ARTIFACT_SHARE_DAYS);
export type ArtifactShareDays = z.infer<typeof artifactShareDaysSchema>;

export const sharedPageSchema = z.object({
  shareId: z.string(),
  url: z.string(),
  expiresAt: z.string(),
  hasPasscode: z.boolean(),
  createdAt: z.string(),
});
export type SharedPageLink = z.infer<typeof sharedPageSchema>;

export const artifactShareSchema = sharedPageSchema.extend({
  version: z.number().int().positive(),
});
export type ArtifactShare = z.infer<typeof artifactShareSchema>;

const shareStatusFields = {
  available: z.boolean(),
  service: artifactShareServiceSchema.nullable(),
  host: z.string().nullable(),
  days: z.array(z.number().int().positive()),
};

export const artifactShareStatusSchema = z.object({
  ...shareStatusFields,
  share: artifactShareSchema.nullable(),
});
export type ArtifactShareStatus = z.infer<typeof artifactShareStatusSchema>;

export const meetingShareStatusSchema = z.object({
  ...shareStatusFields,
  share: sharedPageSchema.nullable(),
});
export type MeetingShareStatus = z.infer<typeof meetingShareStatusSchema>;

export const ARTIFACT_SHARE_THEME_COLORS = [
  'bg',
  'card',
  'text',
  'muted',
  'line',
  'accent',
  'accentInk',
  'ok',
  'bad',
  'strip',
] as const;
export const ARTIFACT_SHARE_THEME_COLOR_PATTERN = /^#[0-9a-f]{6}$/;

const themeColorSchema = z.string().regex(ARTIFACT_SHARE_THEME_COLOR_PATTERN);

export const artifactShareThemeSchema = z.strictObject({
  scheme: z.enum(['light', 'dark']),
  bg: themeColorSchema,
  card: themeColorSchema,
  text: themeColorSchema,
  muted: themeColorSchema,
  line: themeColorSchema,
  accent: themeColorSchema,
  accentInk: themeColorSchema,
  ok: themeColorSchema,
  bad: themeColorSchema,
  strip: themeColorSchema,
});
export type ArtifactShareTheme = z.infer<typeof artifactShareThemeSchema>;

export const createArtifactShareRequestSchema = z.object({
  expiresInDays: artifactShareDaysSchema,
  passcode: z.boolean(),
  service: artifactShareServiceSchema.optional(),
  host: z.string().max(300).optional(),
  theme: artifactShareThemeSchema.optional(),
});
export type CreateArtifactShareRequest = z.infer<typeof createArtifactShareRequestSchema>;

export const createdArtifactShareSchema = z.object({
  share: artifactShareSchema,
  passcode: z.string().nullable(),
});
export type CreatedArtifactShare = z.infer<typeof createdArtifactShareSchema>;

export const createdMeetingShareSchema = z.object({
  share: sharedPageSchema,
  passcode: z.string().nullable(),
});
export type CreatedMeetingShare = z.infer<typeof createdMeetingShareSchema>;

export const alreadySharedSchema = z.object({
  error: z.string(),
  share: artifactShareSchema,
});

export const meetingAlreadySharedSchema = z.object({
  error: z.string(),
  share: sharedPageSchema,
});

export function artifactSharePath(id: string, version: number): string {
  return `/artifacts/${id}/versions/${version}/share`;
}

export function meetingSharePath(id: string): string {
  return `/meetings/${id}/share`;
}
