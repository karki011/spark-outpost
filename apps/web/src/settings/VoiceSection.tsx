import { useCompanionStatus } from '../desktop/use-companion-status.ts';
import { RowHelp } from './RowHelp.tsx';
import { useId, useRef, useState } from 'react';
import { useAssistantIdentity } from '../api/assistant-identity.ts';
import { wakeNameSchema, VOICE_DEFAULT_SHORTCUT, type VoiceStatus } from '@spark-outpost/contracts';
import { VoiceExtras, VoiceSwitch } from './VoiceExtras.tsx';
import { shortcutKeys } from '../desktop/shortcut-keys.ts';
import { CheckIcon } from '../ui/icons.tsx';
import { desktopSpeech, useSpeechStatusState } from '../voice/speech-bridge.ts';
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
      label: 'Default',
      text: 'Push to talk. Listening for Spark is optional.',
    },
    {
      label: 'Stays on the Mac',
      text: 'Wake detection and transcription. You can opt in to cloud speech separately.',
    },
    {
      label: 'Download',
      text: 'Parakeet downloads once, about 549 MB.',
    },
  ],
};

const SPEAK_INFO = {
  lead: 'Reads Ask Spark’s replies and what an open command found with your chosen voice.',
  items: [{ label: 'Stop', text: 'Esc or a new press stops it before the mic opens.' }],
};

const SHORTCUT_LABEL = 'Shortcut';
const SHORTCUT_TAKEN =
  'Another app is using this shortcut, so only the Fn shortcut and the mic buttons work. Pick a different one.';
const HOLD_LABEL = 'Hold to talk';

const JEV_LABEL = 'Route Pilot requests with Jev';

const VOICE_ROWS = [
  'Voice',
  SPEECH_MODEL_LABEL,
  SHORTCUT_LABEL,
  HOLD_LABEL,
  'Listen for Spark',
  'Use assistant name',
  'Voice ID',
  'Screen awareness',
  'Local vision',
  'Hands-free questions',
  'Ask during meetings',
  JEV_LABEL,
  'Speak answers',
  'ElevenLabs',
] as const;

export function voiceRows(jev: boolean): readonly string[] {
  return jev ? VOICE_ROWS : VOICE_ROWS.filter((row) => row !== JEV_LABEL);
}

const SHOWN_WHEN_OFF: readonly string[] = VOICE_ROWS.slice(1);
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

export function VoiceSection({ jev }: { jev: boolean }) {
  const island = useCompanionStatus();
  const [status, setStatus] = useSpeechStatusState();
  const { name } = useAssistantIdentity(!!status?.settings.wakeWord);
  const phrase = status?.settings.wakeName ?? wakeNameSchema.safeParse(name).data;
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
              ? 'On. Press the shortcut or a mic button to talk.'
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
      {on && (
        <VoiceSwitch
          label="Listen for Spark"
          standsFor={
            status.settings.wakeWord
              ? undefined
              : ['Use assistant name', 'Voice ID', 'Hands-free questions', 'Ask during meetings']
          }
          disabled={!island?.enabled && !status.settings.wakeWord}
          checked={!!status.settings.wakeWord}
          hint={
            !island?.enabled
              ? 'Turn on Show Spark Island in Notifications'
              : status.settings.wakeWord
                ? status.wakeState === 'ready'
                  ? 'Listening on this Mac'
                  : 'Paused or unavailable'
                : 'Off'
          }
          info={{
            lead: 'Keeps the microphone open while Spark runs, even with the main window closed. Say “Spark” or “Hey Spark” and your question.',
            items: [
              {
                label: 'Privacy',
                text: 'Nearby voices can trigger Scout. Wake detection stays on this Mac. Questions start as drafts.',
              },
            ],
          }}
          onChange={(wakeWord) =>
            void speech
              .update(wakeWord ? { wakeWord } : { wakeWord, handsFree: false, meetingWake: false })
              .then(take)
          }
        />
      )}
      {on && status.settings.wakeWord && (
        <VoiceSwitch
          label="Use assistant name"
          checked={!!status.settings.wakeName}
          disabled={!phrase}
          hint={
            phrase
              ? `Say “Hey ${phrase}” or “Hey Spark”`
              : name
                ? 'Use letters and spaces, without Spark as the first word.'
                : 'Set a name in Settings → Spark assistant.'
          }
          info={{
            lead: 'Say Hey before the name. Spark still works. Nearby voices can trigger either phrase.',
            items: [{ label: 'Meetings', text: 'Also works when Ask during meetings is on.' }],
          }}
          onChange={(on) =>
            void speech.update({ wakeName: on && phrase ? phrase : null }).then(take)
          }
        />
      )}
      <VoiceExtras status={status} take={take} />
      {on && status.settings.wakeWord && (
        <>
          <VoiceSwitch
            label="Hands-free questions"
            checked={!!status.settings.handsFree}
            hint={
              status.settings.verifySpeaker
                ? 'Voice ID filters questions. Similar voices or recordings could still match.'
                : 'Anyone nearby can send questions to Ask Spark. Follow-ups stay open for 8 seconds.'
            }
            info={{
              lead: 'Questions go to your configured AI provider. After an answer you have eight seconds to follow up without saying Spark.',
              items: [{ label: 'Actions', text: 'Voice cannot approve a permission card.' }],
            }}
            onChange={(handsFree) => void speech.update({ handsFree }).then(take)}
          />
          <VoiceSwitch
            label="Ask during meetings"
            checked={!!status.settings.meetingWake}
            disabled={!!status.settings.verifySpeaker}
            hint={
              status.settings.verifySpeaker
                ? 'Unavailable with Voice ID because meeting transcripts cannot verify your voice.'
                : 'Use the meeting transcript for silent answers'
            }
            info={{
              lead: 'Sends addressed questions from your microphone transcript to the live meeting assistant.',
              items: [{ label: 'Paused', text: 'Off in Listen only and phone-only mode.' }],
            }}
            onChange={(meetingWake) => void speech.update({ meetingWake }).then(take)}
          />
        </>
      )}
      {on && jev && (
        <VoiceSwitch
          label={JEV_LABEL}
          checked={!!status.settings.jevRouting}
          hint="After you click Start Pilot, Spark can send redacted request text to TypeSafe for routing."
          info={{
            lead: 'Jev helps identify simple Mac commands. Audio stays on this Mac.',
            items: [
              { label: 'Approvals', text: 'Jev cannot grant access to apps or approve actions.' },
            ],
          }}
          onChange={(jevRouting) => void speech.update({ jevRouting }).then(take)}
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
      {on && status.settings.speakAnswers && <CloudVoice status={status} take={take} />}
    </div>
  );
}

function CloudVoice({ status, take }: { status: VoiceStatus; take: (next: VoiceStatus) => void }) {
  const [key, setKey] = useState('');
  const [voiceId, setVoice] = useState(status.settings.voiceId ?? 'JBFqnCBsd6RMkjVDRZzb');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async (elevenLabs: boolean, apiKey?: string) => {
    setBusy(true);
    const result = await desktopSpeech()
      ?.update({
        elevenLabs,
        ...(apiKey !== undefined && { apiKey }),
        ...(elevenLabs && { voiceId }),
      })
      .catch(() => null);
    setBusy(false);
    setError(!result);
    setKey('');
    if (result) take(result);
  };
  return (
    <>
      <VoiceSwitch
        label="ElevenLabs"
        checked={!!status.settings.elevenLabs}
        disabled={busy || !status.cloudConfigured}
        hint="Sends reply text to ElevenLabs. Usage may cost money."
        info={{
          lead: 'Uses Flash v2.5 with your API key. Your Mac reads answers if the service is unavailable.',
          items: [{ label: 'Storage', text: 'Your key is encrypted on this Mac.' }],
        }}
        onChange={(on) => void save(on)}
      />
      <form
        className="voice-cloud"
        onSubmit={(e) => {
          e.preventDefault();
          void save(true, key.trim() || undefined);
        }}
      >
        <input
          className="inp"
          aria-label="ElevenLabs API key"
          type="password"
          autoComplete="off"
          placeholder={status.cloudConfigured ? 'Replace API key' : 'API key'}
          required={!status.cloudConfigured}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <input
          className="inp"
          title="ElevenLabs voice ID"
          aria-label="ElevenLabs voice ID"
          required
          pattern="[A-Za-z0-9_\-]{1,80}"
          value={voiceId}
          onChange={(e) => setVoice(e.target.value)}
        />
        <button className="btn sm" disabled={busy}>
          Save and enable
        </button>
        {status.cloudConfigured && (
          <button
            type="button"
            className="btn sm"
            disabled={busy}
            onClick={() => void save(false, '')}
          >
            Forget key
          </button>
        )}
        {error && <p role="alert">Couldn’t save. Check the key and unlock this Mac.</p>}
      </form>
    </>
  );
}
