import { wakeNameSchema, voiceShortcutModeSchema } from '@spark-outpost/contracts';
import type { SettingsPatch } from './voice.ts';
export function patchFrom(value: unknown): SettingsPatch | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const patch: SettingsPatch = {};
  for (const field of [
    'verifySpeaker',
    'screenAware',
    'localVision',
    'wakeWord',
    'handsFree',
    'conversation',
    'meetingWake',
    'jevRouting',
    'elevenLabs',
  ] as const) {
    if (typeof record[field] === 'boolean') patch[field] = record[field];
  }
  if (typeof record.voiceId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(record.voiceId))
    patch.voiceId = record.voiceId;
  if (typeof record.speakAnswers === 'boolean') patch.speakAnswers = record.speakAnswers;
  if (typeof record.hold === 'boolean') patch.hold = record.hold;
  const name = wakeNameSchema.nullable().safeParse(record.wakeName);
  if (name.success) patch.wakeName = name.data;
  const mode = voiceShortcutModeSchema.safeParse(record.shortcutMode);
  if (mode.success) patch.shortcutMode = mode.data;
  return patch;
}
