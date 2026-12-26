import {
  type VoiceSettings,
  type VoiceShortcutResult,
  type VoiceStatus,
  VOICE_DEFAULT_SHORTCUT,
} from '@spark-outpost/contracts';
import { SHORTCUT_INVALID, SHORTCUT_TAKEN } from '../companion.ts';
import { isAccelerator } from '../companion-settings.ts';
import type { VoiceEffects } from './voice-effects.ts';

export function createShortcut(
  effects: VoiceEffects,
  read: () => VoiceSettings,
  press: () => void,
  snapshot: () => VoiceStatus,
  publish: () => void,
  commit: (value: VoiceSettings) => void,
) {
  let registered: string | null = null;
  let shortcutFailed = false;
  const bindShortcut = () => {
    const wanted = read().enabled ? read().shortcut : null;
    if (registered === wanted) return;
    if (registered) effects.unregister(registered);
    registered = null;
    shortcutFailed = false;
    if (!wanted) return;
    if (effects.register(wanted, () => press())) registered = wanted;
    else shortcutFailed = true;
  };

  const rebind = (next: string): boolean => {
    const previous = registered;
    if (previous) effects.unregister(previous);
    registered = null;
    if (effects.register(next, () => press())) {
      registered = next;
      shortcutFailed = false;
      return true;
    }
    if (previous && effects.register(previous, () => press())) registered = previous;
    else shortcutFailed = true;
    return false;
  };

  return {
    bindShortcut,
    failed: () => shortcutFailed,
    dispose() {
      if (registered) effects.unregister(registered);
      registered = null;
    },
    setShortcut(accelerator: string | null): VoiceShortcutResult {
      const settings = read();
      const fail = (error: string) => ({ status: snapshot(), error });
      const next = accelerator ?? VOICE_DEFAULT_SHORTCUT;
      if (!isAccelerator(next)) return fail(SHORTCUT_INVALID);
      const owner = effects.takenBy(next);
      if (owner) return fail(`This shortcut already opens ${owner}.`);
      if (next === settings.shortcut) return { status: snapshot(), error: null };
      if (settings.enabled && !rebind(next)) {
        publish();
        return fail(SHORTCUT_TAKEN);
      }
      commit({ ...settings, shortcut: next });
      publish();
      return { status: snapshot(), error: null };
    },
  };
}
