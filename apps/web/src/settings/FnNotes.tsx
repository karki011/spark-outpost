import type { VoiceFnSetting, VoiceStatus } from '@spark-outpost/contracts';
import { Keys, keysText } from '../ui/Keys.tsx';
import { desktopSpeech, type PrivacyPage } from '../voice/speech-bridge.ts';

const FN_USES: Record<Exclude<VoiceFnSetting, 'free'>, string> = {
  emoji: 'Show Emoji & Symbols',
  input_source: 'Change Input Source',
  dictation: 'Dictation',
};

function Shortcut({ keys }: { keys: string[] }) {
  return (
    <>
      <Keys keys={keys} />
      <span className="sr-only">{keysText(keys)}</span>
    </>
  );
}

function OpenSettings({ page, label }: { page: PrivacyPage; label: string }) {
  return (
    <button
      type="button"
      className="btn sm"
      onClick={() => void desktopSpeech()?.openSettings(page)}
    >
      {label}
    </button>
  );
}

export function FnNotes({ status, keys }: { status: VoiceStatus; keys: string[] }) {
  const gesture = status.settings.hold ? 'Hold Fn' : 'Fn twice';
  const fn = status.settings.shortcutMode === 'fn';
  if (fn && status.helper !== 'ready')
    return <p className="fda-note">Fn is off. The voice helper is missing.</p>;
  if (status.fnSetting === 'free') {
    if (!fn) return null;
    if (!status.inputMonitoring) {
      return (
        <p className="fda-note">
          {gesture} needs Input Monitoring for Spark Outpost.{' '}
          <OpenSettings page="input-monitoring" label="Open Input Monitoring settings" />
        </p>
      );
    }
    return status.fnActive ? (
      <p>
        {status.settings.hold ? 'Hold Fn to talk.' : 'Fn twice starts listening.'}{' '}
        <Shortcut keys={keys} /> still works.
      </p>
    ) : (
      <p className="fda-note">
        Spark couldn't start the Fn shortcut. Reconnect Fn or use the microphone button.
      </p>
    );
  }
  const use = FN_USES[status.fnSetting];
  if (fn && status.fnTaken) {
    return (
      <p>
        {status.settings.hold ? 'Hold Fn to talk.' : 'Fn twice starts listening.'} While Voice uses
        it, Spark takes the 🌐 key from macOS, so pressing 🌐 won't open {use} or Dictation in any
        app. Pick <Shortcut keys={keys} /> to give it back.
      </p>
    );
  }
  if (fn && status.accessibility) {
    return (
      <p className="fda-note">
        Spark couldn't take the 🌐 key from macOS, so {gesture} is off and <Shortcut keys={keys} />{' '}
        starts Voice. Reconnect Fn or set <b>Press 🌐 key to</b> Do Nothing and give Dictation
        another shortcut. <OpenSettings page="keyboard" label="Open Keyboard settings" />
      </p>
    );
  }
  if (status.accessibility) {
    return (
      <p className="voice-keys-hint">
        macOS uses the 🌐 key for {use}. Picking {gesture} lets Spark take 🌐 while Voice is on, so
        it won't open {use} or Dictation.
      </p>
    );
  }
  return (
    <p className="fda-note">
      {gesture} isn't available yet: macOS uses the 🌐 key for {use}, so Spark uses{' '}
      <Shortcut keys={keys} />. Allow Accessibility for Spark Outpost so Spark can take 🌐 while
      Voice uses it, or set <b>Press 🌐 key to</b> Do Nothing and give Dictation another shortcut.
      Spark notices when you come back.{' '}
      <OpenSettings page="accessibility" label="Open Accessibility settings" />{' '}
      <OpenSettings page="keyboard" label="Open Keyboard settings" />
    </p>
  );
}
