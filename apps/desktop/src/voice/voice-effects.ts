import type {
  KokoroVoice,
  VoiceEvent,
  VoicePurpose,
  VoiceMicPermission,
  VoiceModel,
  VoiceSettings,
  VoiceStatus,
} from '@spark-outpost/contracts';
import type { VoiceHelper } from './helper-process.ts';
import type { FetchModel } from './model.ts';

export interface VoiceEffects {
  helper: VoiceHelper;
  wakeFile?: string;
  voiceStorage?: {
    isEncryptionAvailable(): boolean;
    encryptString(plain: string): Buffer;
    decryptString(data: Buffer): string;
  };
  helperExists(): boolean;
  settings: VoiceSettings;
  save(settings: VoiceSettings): void;
  screenGranted?(): boolean;
  micStatus(): VoiceMicPermission;
  askMic(): Promise<boolean>;
  modelDir: string;
  models: readonly VoiceModel[];
  vadPath: string;
  fetch: FetchModel;
  locked(): boolean;
  register(accelerator: string, run: () => void): boolean;
  unregister(accelerator: string): void;
  takenBy(accelerator: string): string | null;
  sendTo(owner: number, event: VoiceEvent, purpose?: VoicePurpose): void;
  sendIsland(event: VoiceEvent): void;
  sendFocused(event: VoiceEvent): boolean;
  islandAvailable?(): boolean;
  meetingRecording(): boolean;
  renderSpeech?(
    line: string,
    voice: string | undefined,
    signal: AbortSignal,
  ): Promise<string | undefined>;
  renderKokoro?(text: string, voice: KokoroVoice, signal: AbortSignal): Promise<string>;
  cloudConfigured?(): boolean;
  voiceOver(): boolean;
  language: string;
  allowFileInput: boolean;
  changed(status: VoiceStatus): void;
  log(line: string): void;
}
