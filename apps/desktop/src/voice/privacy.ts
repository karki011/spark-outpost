import { systemPreferences } from 'electron';
import {
  VOICE_ACCESSIBILITY_SETTINGS_URL,
  VOICE_INPUT_MONITORING_SETTINGS_URL,
  VOICE_KEYBOARD_SETTINGS_URL,
  VOICE_MICROPHONE_SETTINGS_URL,
  type VoiceMicPermission,
} from '@spark-outpost/contracts';

export const PRIVACY_PAGES: Record<string, string> = {
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  microphone: VOICE_MICROPHONE_SETTINGS_URL,
  'input-monitoring': VOICE_INPUT_MONITORING_SETTINGS_URL,
  keyboard: VOICE_KEYBOARD_SETTINGS_URL,
  accessibility: VOICE_ACCESSIBILITY_SETTINGS_URL,
};

export function micStatus(): VoiceMicPermission {
  const status = systemPreferences.getMediaAccessStatus('microphone');
  if (status === 'granted') return 'granted';
  return status === 'not-determined' ? 'not_determined' : 'denied';
}
