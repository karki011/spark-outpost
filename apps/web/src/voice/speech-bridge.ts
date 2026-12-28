import { useEffect, useRef, useState } from 'react';
import type {
  PilotSearch,
  ScreenAction,
  ScreenResult,
  VoiceEvent,
  VoiceListenResult,
  VoicePurpose,
  VoiceSettings,
  VoiceShortcutResult,
  VoiceStatus,
} from '@spark-outpost/contracts';

type Unsubscribe = () => void;

export type PrivacyPage =
  'screen' | 'microphone' | 'input-monitoring' | 'keyboard' | 'accessibility';

export interface DesktopSpeech {
  pilotPreview?(text: string): Promise<PilotSearch | null>;
  pilotChallenge?(input: { key: string; phrase?: string } | null): Promise<boolean>;
  pilotSearch?(content: string | null): Promise<{ ok: boolean; message: string }>;
  enroll?(step: number | 'cancel' | 'forget' | 'prepare'): Promise<boolean>;
  kokoro?(action: 'status' | 'install' | 'cancel' | 'heart' | 'michael'): Promise<boolean>;
  vision?(
    action: 'status' | 'download' | 'cancel' | 'start' | 'install' | 'installer',
  ): Promise<'unavailable' | 'missing' | 'ready' | 'stopped' | 'install' | 'error'>;
  screen?(action: ScreenAction): Promise<ScreenResult>;
  status(): Promise<VoiceStatus | null>;
  turnOn(): Promise<VoiceStatus | null>;
  turnOff(): Promise<VoiceStatus | null>;
  download(): Promise<VoiceStatus | null>;
  cancelDownload(): Promise<VoiceStatus | null>;
  update(
    patch: Partial<
      Pick<
        VoiceSettings,
        | 'speakAnswers'
        | 'shortcutMode'
        | 'hold'
        | 'verifySpeaker'
        | 'screenAware'
        | 'localVision'
        | 'wakeWord'
        | 'wakeName'
        | 'handsFree'
        | 'conversation'
        | 'meetingWake'
        | 'jevRouting'
        | 'kokoro'
        | 'elevenLabs'
        | 'voiceId'
      >
    > & { apiKey?: string },
  ): Promise<VoiceStatus | null>;
  setShortcut(accelerator: string | null): Promise<VoiceShortcutResult | null>;
  listen(
    purpose: VoicePurpose,
    hint: string,
    file?: string,
    holdId?: string,
  ): Promise<VoiceListenResult>;
  stop(id: string): Promise<void>;
  cancel(id: string): Promise<void>;
  speak(text: string): Promise<string | null>;
  follow?(): Promise<void>;
  hush(): Promise<void>;
  setPressTarget?(on: boolean): Promise<void>;
  pressIsland?(holdId?: string): Promise<void>;
  openSettings(page: PrivacyPage): Promise<void>;
  onEvent(callback: (event: VoiceEvent) => void): Unsubscribe;
  onChange(callback: (status: VoiceStatus) => void): Unsubscribe;
}

export function desktopSpeech(): DesktopSpeech | null {
  if (typeof window === 'undefined') return null;
  const desktop = (window as { sparkDesktop?: { speech?: DesktopSpeech } }).sparkDesktop;
  return desktop?.speech ?? null;
}

export function useSpeechStatus(): VoiceStatus | null {
  return useSpeechStatusState()[0];
}

export function useSpeechStatusState() {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  useEffect(() => {
    const speech = desktopSpeech();
    if (!speech) return;
    let live = true;
    let latest = 0;
    const load = () => {
      const asked = ++latest;
      void speech.status().then((next) => {
        if (live && asked === latest) setStatus(next);
      });
    };
    load();
    const off = speech.onChange((next) => {
      latest += 1;
      setStatus(next);
    });
    window.addEventListener('focus', load);
    return () => {
      live = false;
      off();
      window.removeEventListener('focus', load);
    };
  }, []);
  return [status, setStatus] as const;
}

export function useSpeechEvents(callback: (event: VoiceEvent) => void): void {
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  });
  useEffect(() => {
    const speech = desktopSpeech();
    if (!speech) return;
    return speech.onEvent((event) => latest.current(event));
  }, []);
}
