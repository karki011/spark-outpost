import { useCompanionStatus } from '../desktop/use-companion-status.ts';
import { RowHelp } from './RowHelp.tsx';
import { useId, useRef, useState } from 'react';
import { VOICE_DEFAULT_SHORTCUT, type VoiceStatus } from '@spark-outpost/contracts';
import { Switch } from '../ui/Switch.tsx';
import { shortcutKeys } from '../desktop/shortcut-keys.ts';
import { CheckIcon } from '../ui/icons.tsx';
import { desktopSpeech, useSpeechStatusState } from '../voice/speech-bridge.ts';
import { SettingRow } from './SettingRow.tsx';
import { RECORDING_HINT, ShortcutPicker, useShortcutPicker } from './ShortcutPicker.tsx';
import { SPEECH_MODEL_LABEL, SpeechModels } from './SpeechModels.tsx';
import { useSettingFocus } from './setting-focus.ts';
import { FnNotes } from './FnNotes.tsx';
import '../providers/providers.css';
import './full-disk-access.css';
import './mac-control.css';

const VOICE_INFO = {
  lead: 'Push to talk: press the shortcut or a mic button, speak, and Spark turns it into text on this Mac.',
  items: [
    {
      label: 'Never',
      text: 'Always listening, a wake word, or starting work without your confirm.',
    },
    {
      label: 'Stays on the Mac',
      text: 'Audio and spoken answers. Text leaves only when you send it.',
    },
    {
      label: 'Download',
      text: 'Parakeet downloads once, about 549 MB.',
    },
  ],
};

const SPEAK_INFO = {
  lead: 'Reads instant answers, Ask Spark’s replies and what an open command found with an Apple system voice.',
  items: [{ label: 'Stop', text: 'Esc or a new press stops it before the mic opens.' }],
};

const SHORTCUT_LABEL = 'Shortcut';
const SHORTCUT_TAKEN =
  'Another app is using this shortcut, so only the Fn shortcut and the mic buttons work. Pick a different one.';
const HOLD_LABEL = 'Hold to talk';

export const VOICE_ROWS = [
  'Voice',
  SPEECH_MODEL_LABEL,
  SHORTCUT_LABEL,
  HOLD_LABEL,
  'Speak answers',
] as const;

const SHOWN_WHEN_OFF: readonly string[] = [SPEECH_MODEL_LABEL, SHORTCUT_LABEL, HOLD_LABEL];
const SHOWN_WITH_FN: readonly string[] = [HOLD_LABEL];

function hiddenRows(on: boolean, fn: boolean): readonly string[] | undefined {
  if (!on) return SHOWN_WHEN_OFF;
  return fn ? undefined : SHOWN_WITH_FN;
}

function Pill({ ok, text }: { ok: boolean; text: string }) {
  if (!ok) return <span className="fda-pill">{text}</span>;
  return (
    <span className="pill-ok">
      <CheckIcon />
      {text}
    </span>
  );
}

function VoiceSwitch(props: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  info: typeof SPEAK_INFO;
  standsFor?: readonly string[] | undefined;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  const hintId = useId();
  return (
    <SettingRow
      label={props.label}
      controlId={id}
      info={props.info}
      disabled={props.disabled ?? false}
      hint={props.hint}
      hintId={hintId}
      standsFor={props.standsFor}
    >
      <Switch
        id={id}
        label={props.label}
        checked={props.checked}
        disabled={props.disabled ?? false}
        describedBy={hintId}
        onChange={props.onChange}
      />
    </SettingRow>
  );
}

function Shortcut({
  status,
  onStatus,
}: {
  status: VoiceStatus;
  onStatus: (next: VoiceStatus | null) => void;
}) {
  const speech = desktopSpeech()!;
  const island = useCompanionStatus();
  const [checkedSince, setCheckedSince] = useState(() => Date.now());
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setCheckedSince(Date.now());
    setRetrying(true);
    try {
      onStatus(await speech.update({}));
    } finally {
      setRetrying(false);
    }
  };
  const fn = status.settings.shortcutMode === 'fn';
  const keys = shortcutKeys(status.settings.shortcut);
  const hintId = useId();
  const picker = useShortcutPicker(async (next) => (await speech.setShortcut(next))?.error ?? null);
  const problem = picker.error ?? (status.shortcutFailed ? SHORTCUT_TAKEN : null);
  const card = useRef<HTMLElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  useSettingFocus(SHORTCUT_LABEL, card, choices);
  return (
    <section ref={card} className="pcard fda-card" aria-label="Voice shortcut">
      <div className="pc-head">
        <span className="nm">
          <b>
            {SHORTCUT_LABEL}{' '}
            <RowHelp
              topic={SHORTCUT_LABEL}
              text="Press to start, press again to stop. Use any modifier with a letter, number or Space."
            />
          </b>
        </span>
      </div>
      <div className="pc-body">
        <div ref={choices} className="voice-modes" role="radiogroup" aria-label="Voice shortcut">
          <span className="voice-mode">
            <label>
              <input
                type="radio"
                name="voice-shortcut"
                aria-label={`Use ${keys.join('')}`}
                checked={!fn}
                onChange={() => void speech.update({ shortcutMode: 'keys' }).then(onStatus)}
              />{' '}
              Use
            </label>
            <ShortcutPicker
              label="Voice shortcut"
              accelerator={status.settings.shortcut}
              isDefault={status.settings.shortcut === VOICE_DEFAULT_SHORTCUT}
              describedBy={hintId}
              picker={picker}
            />
          </span>
          <label>
            <input
              type="radio"
              name="voice-shortcut"
              checked={fn}
              onChange={() => void speech.update({ shortcutMode: 'fn' }).then(onStatus)}
            />{' '}
            {status.settings.hold ? 'Hold Fn' : 'Use Fn twice'}
          </label>
        </div>
        <p
          hidden={!problem && !picker.recording}
          id={hintId}
          className={problem ? 'fda-note' : 'voice-keys-hint'}
        >
          {problem ??
            (picker.recording ? RECORDING_HINT : 'Any modifier with a letter, number or Space.')}
        </p>
        {fn && status.helper === 'ready' && (
          <div className="voice-mode">
            <span role="status">
              <Pill
                ok={status.fnActive}
                text={
                  !status.fnActive
                    ? 'Fn inactive'
                    : (status.fnPressedAt ?? 0) > checkedSince
                      ? 'Fn detected'
                      : 'Fn active'
                }
              />
            </span>
            <button
              className="btn ghost sm"
              type="button"
              disabled={retrying}
              onClick={() => void retry()}
            >
              {retrying ? 'Reconnecting…' : 'Reconnect Fn'}
            </button>
          </div>
        )}
        {fn && status.fnActive && island?.enabled === false && (
          <p className="voice-keys-hint">
            Close Settings and {status.settings.hold ? 'hold Fn' : 'double-tap Fn'} in a chat to
            dictate. To use Fn outside chats, turn on Show Spark Island in Notifications.
          </p>
        )}
        <FnNotes status={status} keys={keys} />
      </div>
    </section>
  );
}

function Setup({ status }: { status: VoiceStatus }) {
  const speech = desktopSpeech()!;
  const micOk = status.mic === 'granted';
  return (
    <section className="pcard fda-card" aria-label="Microphone">
      <div className="pc-head">
        <span className="nm">
          <b>
            Microphone{' '}
            <RowHelp
              topic="Microphone"
              text="Spark Outpost needs microphone access in macOS. Spoken commands are in English. Dictation follows the model."
            />
          </b>
        </span>
        <Pill ok={micOk} text={micOk ? 'Allowed' : 'Not yet'} />
      </div>
      {!micOk && (
        <div className="pc-body">
          <div className="mac-actions">
            <button
              type="button"
              className="btn sm"
              onClick={() => void speech.openSettings('microphone')}
            >
              Open Microphone settings
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export function VoiceSection() {
  const [status, setStatus] = useSpeechStatusState();
  const [busy, setBusy] = useState(false);
  const speech = desktopSpeech();
  if (!speech || !status) return null;
  const take = (next: VoiceStatus | null) => {
    if (next) setStatus(next);
  };
  const missing = status.helper !== 'ready';
  const on = status.settings.enabled;
  const toggle = async (next: boolean) => {
    setBusy(true);
    take(await (next ? speech.turnOn() : speech.turnOff()));
    setBusy(false);
  };
  return (
    <div className="mac-control">
      <VoiceSwitch
        label="Voice"
        info={VOICE_INFO}
        standsFor={hiddenRows(on, status.settings.shortcutMode === 'fn')}
        checked={on}
        disabled={busy || missing}
        hint={
          missing
            ? 'This build has no voice helper. From source, run pnpm desktop:voice.'
            : on
              ? 'On. Press the shortcut or a mic button to talk; nothing starts until you confirm.'
              : 'Off. Spark never listens.'
        }
        onChange={(next) => void toggle(next)}
      />
      {on && <SpeechModels status={status} onStatus={take} />}
      {on && <Setup status={status} />}
      {on && <Shortcut status={status} onStatus={take} />}
      {on && status.settings.shortcutMode === 'fn' && (
        <VoiceSwitch
          label={HOLD_LABEL}
          info={{
            lead: 'Hold Fn to dictate, release to finish. Press ⌘ Fn to toggle hands-free recording.',
            items: [],
          }}
          checked={status.settings.hold}
          hint={
            status.settings.hold
              ? 'Hold Fn to talk. ⌘ Fn toggles hands-free.'
              : 'Double-tap Fn or press ⌘ Fn to start and stop.'
          }
          onChange={(next) => void speech.update({ hold: next }).then(take)}
        />
      )}
      <VoiceSwitch
        label="Speak answers"
        info={SPEAK_INFO}
        checked={status.settings.speakAnswers}
        disabled={!on}
        hint={
          status.settings.speakAnswers
            ? 'Answers are read aloud. Off while VoiceOver runs.'
            : 'Off. Answers are only shown.'
        }
        onChange={(next) => void speech.update({ speakAnswers: next }).then(take)}
      />
    </div>
  );
}
