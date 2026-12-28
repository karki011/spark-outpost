import { z } from 'zod';

export const VOICE_HELPER_NAME = 'spark-voice';

export interface VoiceModelFile {
  file: string;
  url: string;
  sha256: string;
  size: number;
}

export const voiceModelIdSchema = z.enum(['parakeet-v3']);
export type VoiceModelId = z.infer<typeof voiceModelIdSchema>;

export const VOICE_DEFAULT_MODEL: VoiceModelId = 'parakeet-v3';

export const VOICE_PARAKEET_LANGUAGES = [
  'bg',
  'hr',
  'cs',
  'da',
  'nl',
  'en',
  'et',
  'fi',
  'fr',
  'de',
  'el',
  'hu',
  'it',
  'lv',
  'lt',
  'mt',
  'pl',
  'pt',
  'ro',
  'ru',
  'sk',
  'sl',
  'es',
  'sv',
  'uk',
] as const;

export interface VoiceModel extends VoiceModelFile {
  id: VoiceModelId;
  name: string;
  languages: readonly string[];
}

export const VOICE_PARAKEET_V3: VoiceModelFile = {
  file: 'parakeet-tdt-0.6b-v3-Q5_K_M.gguf',
  url: 'https://huggingface.co/handy-computer/parakeet-tdt-0.6b-v3-gguf/resolve/85ac09ea12fc4b1112fa76810059364bc6adc9de/parakeet-tdt-0.6b-v3-Q5_K_M.gguf',
  sha256: 'cc722e76adc1a629fc0b2535de879d99b8160d07ad4c0215e2ca7d7ea0ae4b8f',
  size: 548_946_272,
};

export const VOICE_MODELS: readonly VoiceModel[] = [
  {
    id: 'parakeet-v3',
    name: 'Parakeet',
    languages: VOICE_PARAKEET_LANGUAGES,
    ...VOICE_PARAKEET_V3,
  },
];

export function voiceModel(id: VoiceModelId): VoiceModel {
  return VOICE_MODELS.find((model) => model.id === id)!;
}

export function voiceModelHears(model: VoiceModel, language: string): boolean {
  return model.languages.includes(language);
}

export const VOICE_SILERO: VoiceModelFile = {
  file: 'ggml-silero-v6.2.0.bin',
  url: 'https://huggingface.co/ggml-org/whisper-vad/resolve/9ffd54a1e1ee413ddf265af9913beaf518d1639b/ggml-silero-v6.2.0.bin',
  sha256: '2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987',
  size: 885_098,
};

export const VOICE_MICROPHONE_SETTINGS_URL =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone';
export const VOICE_INPUT_MONITORING_SETTINGS_URL =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent';
export const VOICE_ACCESSIBILITY_SETTINGS_URL =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility';
export const VOICE_KEYBOARD_SETTINGS_URL =
  'x-apple.systempreferences:com.apple.Keyboard-Settings.extension';

export const VOICE_DEFAULT_SHORTCUT = 'Alt+Shift+V';

export const voicePurposeSchema = z.enum(['command', 'dictation', 'confirm']);
export type VoicePurpose = z.infer<typeof voicePurposeSchema>;

export const voiceEndReasonSchema = z.enum(['stopped', 'paused', 'silence']);
export type VoiceEndReason = z.infer<typeof voiceEndReasonSchema>;

export const voiceErrorCodeSchema = z.enum([
  'invalid',
  'mic_denied',
  'no_input_device',
  'model_missing',
  'bad_model',
  'busy',
  'meeting',
  'file_input_off',
  'failed',
]);
export type VoiceErrorCode = z.infer<typeof voiceErrorCodeSchema>;

export const voiceFnSettingSchema = z.enum(['free', 'input_source', 'emoji', 'dictation']);
export type VoiceFnSetting = z.infer<typeof voiceFnSettingSchema>;

export const voiceMicPermissionSchema = z.enum(['granted', 'denied', 'not_determined']);
export type VoiceMicPermission = z.infer<typeof voiceMicPermissionSchema>;

const id = z.string().min(1).max(100);
const text = z.string().max(20_000);

const suggestion = z.enum(['browser', 'slack', 'pilot']).optional();
export type SpokenSuggestion = z.infer<typeof suggestion>;

export const voiceHelperMessageSchema = z.discriminatedUnion('event', [
  z.object({
    id,
    event: z.literal('status'),
    mic: voiceMicPermissionSchema,
    inputMonitoring: z.boolean(),
    model: z.boolean(),
    fnSetting: voiceFnSettingSchema,
    arch: z.enum(['arm64', 'x64']),
    systemAudio: z.boolean().optional(),
    accessibility: z.boolean().optional(),
    fnWatching: z.boolean().optional(),
  }),
  z.object({ id, event: z.enum(['armed', 'waking', 'wake_stop']) }),
  z.object({ id, event: z.literal('voice_sample'), embedding: z.array(z.number()).length(256) }),
  z.object({ id, event: z.literal('voice_rejected') }),
  z.object({
    id,
    event: z.literal('wake_question'),
    suggestion,
    afterWake: z.literal(true).optional(),
    addressed: z.literal(true).optional(),
    verifiedAddressed: z.literal(true).optional(),
    conversation: z.boolean().optional(),
    text,
  }),
  z.object({ id, event: z.literal('meeting_started') }),
  z.object({ id, event: z.literal('meeting_system'), on: z.boolean() }),
  z.object({
    id,
    event: z.literal('meeting_line'),
    source: z.enum(['you', 'others']),
    text,
    startMs: z.number().int().min(0),
    endMs: z.number().int().min(0),
  }),
  z.object({
    id,
    event: z.literal('meeting_partial'),
    source: z.enum(['you', 'others']),
    text,
    startMs: z.number().int().min(0),
  }),
  z.object({ id, event: z.literal('meeting_ended') }),
  z.object({ id, event: z.literal('loaded') }),
  z.object({ id, event: z.literal('level'), level: z.number().min(0).max(1) }),
  z.object({ id, event: z.literal('speech') }),
  z.object({ id, event: z.literal('partial'), text }),
  z.object({ id, event: z.literal('final'), suggestion, text, reason: voiceEndReasonSchema }),
  z.object({ id, event: z.literal('cancelled') }),
  z.object({ id, event: z.literal('spoken') }),
  z.object({ id, event: z.literal('interrupted') }),
  z.object({ id, event: z.literal('hushed') }),
  z.object({ id, event: z.literal('keys'), taking: z.boolean().optional() }),
  z.object({ id, event: z.enum(['fn_twice', 'key_down', 'key_up']) }),
  z.object({
    id: id.nullable(),
    event: z.literal('error'),
    error: voiceErrorCodeSchema,
    detail: z.string().max(500),
  }),
]);
export type VoiceHelperMessage = z.infer<typeof voiceHelperMessageSchema>;

export const voiceShortcutModeSchema = z.enum(['fn', 'keys']);
export type VoiceShortcutMode = z.infer<typeof voiceShortcutModeSchema>;

export const wakeNameSchema = z
  .string()
  .trim()
  .max(40)
  .regex(/^[\p{L}][\p{L}\p{M}]*(?: [\p{L}][\p{L}\p{M}]*)*$/u)
  .refine((name) => !/^spark(?: |$)/i.test(name));

export const kokoroVoiceSchema = z.enum(['heart', 'michael']);
export type KokoroVoice = z.infer<typeof kokoroVoiceSchema>;
export const voiceSettingsSchema = z.object({
  enabled: z.boolean(),
  speakAnswers: z.boolean(),
  verifySpeaker: z.boolean().optional(),
  screenAware: z.boolean().optional(),
  localVision: z.boolean().optional(),
  wakeName: wakeNameSchema.nullable().optional(),
  wakeWord: z.boolean().optional(),
  conversation: z.boolean().optional(),
  handsFree: z.boolean().optional(),
  meetingWake: z.boolean().optional(),
  jevRouting: z.boolean().optional(),
  kokoro: kokoroVoiceSchema.nullable().optional(),
  elevenLabs: z.boolean().optional(),
  voiceId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,80}$/)
    .optional(),
  shortcutMode: voiceShortcutModeSchema,
  shortcut: z.string().max(60),
  hold: z.boolean(),
  model: voiceModelIdSchema,
});
export type VoiceSettings = z.infer<typeof voiceSettingsSchema>;

export const VOICE_DEFAULT_SETTINGS: VoiceSettings = {
  enabled: false,
  speakAnswers: false,
  shortcutMode: 'keys',
  shortcut: VOICE_DEFAULT_SHORTCUT,
  hold: false,
  model: VOICE_DEFAULT_MODEL,
};

export type VoiceModelState = 'missing' | 'downloading' | 'ready' | 'failed';

export interface VoiceModelStatus {
  state: VoiceModelState;
  progress: number | null;
  problem: string | null;
}

export type VoiceModelStatuses = Record<VoiceModelId, VoiceModelStatus>;

export interface VoiceStatus {
  supported: boolean;
  helper: 'ready' | 'missing' | 'failed';
  settings: VoiceSettings;
  mic: VoiceMicPermission;
  inputMonitoring: boolean;
  accessibility: boolean;
  fnSetting: VoiceFnSetting;
  fnActive: boolean;
  screenGranted?: boolean;
  speakerEnrolled?: boolean;
  wakeState?: 'off' | 'ready' | 'unavailable';
  kokoroAvailable?: boolean;
  cloudConfigured?: boolean;
  fnPressedAt?: number;
  fnTaken: boolean;
  shortcutFailed: boolean;
  model: VoiceModelState;
  models: VoiceModelStatuses;
  language: string;
}

export interface VoiceShortcutResult {
  status: VoiceStatus;
  error: string | null;
}

export type ScreenAction = {
  id: string;
  op: 'front' | 'guide' | 'read' | 'visual' | 'press' | 'ask' | 'cancel';
  question?: string;
  style?: 'circle' | 'arrow' | 'spotlight' | 'pencil';
  strokes?: number[][][];
  caption?: string;
};
export interface ScreenResult {
  error?: string;
  name?: string;
  window?: string;
  text?: string;
  image?: string;
  target?: string;
  answer?: string;
  pressed?: boolean;
  pointed?: boolean;
}
export type VoiceEvent =
  | { kind: 'screenClosed' }
  | { kind: 'guideChanged'; id: string }
  | { kind: 'speakerRejected' }
  | { kind: 'wakeStop' }
  | { kind: 'speechInterrupted' }
  | {
      kind: 'wake';
      suggestion?: SpokenSuggestion;
      directOpen?: true;
      verifiedAddressed?: true;
      conversation?: boolean;
      text: string;
      handsFree: boolean;
      meetingId?: string;
    }
  | { kind: 'glow'; active: boolean }
  | { kind: 'press'; file?: string; holdId?: string }
  | { kind: 'release' }
  | { kind: 'level'; id: string; level: number }
  | { kind: 'speech'; id: string }
  | { kind: 'partial'; id: string; text: string }
  | {
      kind: 'final';
      suggestion?: SpokenSuggestion;
      id: string;
      text: string;
      reason: VoiceEndReason;
    }
  | { kind: 'cancelled'; id: string }
  | { kind: 'error'; id: string; error: VoiceErrorCode }
  | { kind: 'spoken'; id: string; interrupted: boolean };

export type VoiceListenResult = { ok: true; id: string } | { ok: false; error: VoiceErrorCode };
