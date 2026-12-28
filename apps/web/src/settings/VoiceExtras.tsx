import { useEffect, useId, useRef, useState } from 'react';
import type { VoiceStatus } from '@spark-outpost/contracts';
import { desktopSpeech, type DesktopSpeech } from '../voice/speech-bridge.ts';
import { Switch } from '../ui/Switch.tsx';
import type { TipContent } from '../ui/Tooltip.tsx';
import { SettingRow } from './SettingRow.tsx';

export function VoiceSwitch(props: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  inline?: boolean;
  info: TipContent;
  standsFor?: readonly string[] | undefined;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  const hintId = useId();
  return (
    <SettingRow
      label={props.label}
      controlId={id}
      inline={props.inline ?? false}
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

type Props = { status: VoiceStatus; take: (status: VoiceStatus | null) => void };

const phrases = [
  'Spark, what meetings do I have this afternoon?',
  'Show me the pull requests waiting for review.',
  'Set a reminder to take a break in ten minutes.',
];

function Enrollment({
  speech,
  take,
  allowed,
}: Pick<Props, 'take'> & { speech: DesktopSpeech; allowed: boolean }) {
  const [step, setStep] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const active = useRef(false);
  const id = useId();
  useEffect(
    () => () => {
      request.current++;
      if (active.current) void speech.enroll?.('cancel').catch(() => false);
    },
    [speech],
  );
  const cancel = () => {
    request.current++;
    active.current = false;
    setBusy(false);
    setStep(null);
    setFailed(false);
    void speech.enroll?.('cancel').catch(() => false);
  };
  const record = async (index: number | 'prepare') => {
    const attempt = ++request.current;
    setBusy(true);
    setFailed(false);
    active.current = true;
    const ok = await speech.enroll?.(index).catch(() => false);
    if (request.current !== attempt) return;
    if (!ok) {
      cancel();
      setFailed(true);
      return;
    }
    if (index === 'prepare') setStep(0);
    else if (index === phrases.length - 1) {
      active.current = false;
      const next = await speech.status().catch(() => null);
      if (request.current !== attempt) return;
      take(next);
      setStep(null);
      setFailed(!next?.speakerEnrolled);
    } else setStep(index + 1);
    setBusy(false);
  };
  return (
    <SettingRow
      label="Voice ID"
      hintId={id}
      inline
      hint={
        failed
          ? 'Voice ID setup failed. Check your network and microphone, then try again in a quiet room.'
          : !allowed
            ? 'Allow microphone access to set up Voice ID.'
            : step === null
              ? busy
                ? 'Preparing the voice model…'
                : 'Optional. Without Voice ID, nearby voices can open supported apps. Setup uses a 26 MB model and three phrases on this Mac.'
              : `Phrase ${step + 1} of 3 · Say “${phrases[step]}”`
      }
    >
      <div className="mac-actions">
        <button
          type="button"
          className="btn sm"
          aria-describedby={id}
          disabled={!allowed || busy}
          onClick={() => void record(step ?? 'prepare')}
        >
          {step === null
            ? busy
              ? 'Preparing…'
              : 'Set up Voice ID'
            : busy
              ? 'Listening…'
              : 'Record phrase'}
        </button>
        {(step !== null || busy) && (
          <button type="button" className="btn ghost sm" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
    </SettingRow>
  );
}

function Speaker({ status, take }: Props) {
  const speech = desktopSpeech()!;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const wake = status.settings.enabled && status.settings.wakeWord;
  if (!status.speakerEnrolled)
    return wake ? (
      <Enrollment speech={speech} take={take} allowed={status.mic === 'granted'} />
    ) : null;
  const forget = async () => {
    setBusy(true);
    const ok = await speech.enroll?.('forget').catch(() => false);
    const next = await speech.status().catch(() => null);
    setFailed(!ok || !next || !!next.speakerEnrolled);
    take(next);
    setBusy(false);
  };
  return (
    <>
      <VoiceSwitch
        label="Voice ID"
        disabled={busy || !wake}
        checked={!!status.settings.verifySpeaker}
        hint={
          wake
            ? status.settings.verifySpeaker
              ? 'Checking your voice for wake requests.'
              : 'Off. Your profile is saved. Nearby voices can open supported apps.'
            : 'Turn on Listen for Spark to use your saved voice.'
        }
        info={{
          lead: 'Reduces accidental wake-ups. A similar voice or recording could still match.',
          items: [
            {
              label: 'Permissions',
              text: 'For Pilot opens and reads, choose Voice ID on the card and say the exact phrase and code.',
            },
          ],
        }}
        onChange={(verifySpeaker) =>
          void speech
            .update(
              verifySpeaker
                ? { verifySpeaker, meetingWake: false }
                : { verifySpeaker, handsFree: false },
            )
            .then(take)
        }
      />
      <div className="mac-actions">
        <button
          type="button"
          className="btn ghost sm"
          disabled={busy}
          onClick={() => void forget()}
        >
          Forget voice
        </button>
        {failed && <span role="alert">Couldn’t remove your voice profile. Try again.</span>}
      </div>
    </>
  );
}

function Vision({ status, take }: Props) {
  const speech = desktopSpeech()!;
  const vision = speech.vision!;
  type Action = Parameters<typeof vision>[0];
  type State =
    Awaited<ReturnType<typeof vision>> | 'checking' | 'downloading' | 'starting' | 'installing';
  const [state, setState] = useState<State>('checking');
  const request = useRef<symbol | null>(null);
  const busy = useRef(false);
  const act = async (action: Action) => {
    const attempt = Symbol();
    request.current = attempt;
    busy.current = action === 'download';
    setState(
      action === 'download'
        ? 'downloading'
        : action === 'start'
          ? 'starting'
          : action === 'install'
            ? 'installing'
            : 'checking',
    );
    const result = await vision(action).catch(() => 'error' as const);
    if (request.current === attempt) {
      busy.current = false;
      setState(result);
    }
  };
  useEffect(() => {
    const attempt = Symbol();
    request.current = attempt;
    void vision('status')
      .then((result) => {
        if (request.current === attempt) setState(result);
      })
      .catch(() => {
        if (request.current === attempt) setState('error');
      });
    return () => {
      request.current = null;
      if (busy.current) void vision('cancel').catch(() => undefined);
    };
  }, [vision]);
  const hints: Record<State, string> = {
    checking: 'Checking Ollama…',
    ready: 'Qwen3-VL 2B is ready on this Mac.',
    missing: 'Ollama is running. Download the vision model to continue.',
    stopped: 'Ollama is installed. Start it on this Mac.',
    install:
      'Install the current Homebrew ollama formula and start it locally. Download size varies. Model download is separate.',
    unavailable: 'Install Ollama for Mac, then check again.',
    error: 'Setup failed. Check your connection and available storage.',
    downloading: 'Downloading Qwen3-VL 2B…',
    installing: 'Installing and starting Ollama…',
    starting: 'Starting Ollama…',
  };
  const on = !!status.settings.localVision;
  const button = (action: Action, label: string) => (
    <button type="button" className="btn sm" onClick={() => void act(action)}>
      {label}
    </button>
  );
  return (
    <>
      <VoiceSwitch
        label="Local vision"
        inline
        checked={on}
        disabled={!on && state !== 'ready'}
        hint={on && state !== 'ready' ? 'Local vision paused. ' + hints[state] : hints[state]}
        info={{
          lead: 'Ask locally sends a window image to the service at 127.0.0.1:11434. Spark checks the reported model but cannot verify the service is Ollama.',
          items: [
            {
              label: 'Model',
              text: 'Qwen3-VL 2B answers screen questions only. Your assistant provider handles Pilot tasks.',
            },
            { label: 'Memory', text: 'The model unloads after one minute of inactivity.' },
          ],
        }}
        onChange={(localVision) => void speech.update({ localVision }).then(take)}
      />
      {state !== 'ready' && (
        <div className="mac-actions">
          {state === 'stopped' && button('start', 'Start Ollama')}
          {state === 'install' && button('install', 'Install and start Ollama')}
          {state === 'unavailable' && button('installer', 'Get Ollama for Mac ↗')}
          {state === 'missing' && button('download', 'Download Qwen3-VL 2B · 1.9 GB')}
          {(state === 'unavailable' || state === 'error') && button('status', 'Check again')}
          {(state === 'downloading' || state === 'installing' || state === 'starting') &&
            button('cancel', 'Cancel')}
        </div>
      )}
    </>
  );
}

export function VoiceExtras(props: Props) {
  const speech = desktopSpeech()!;
  const { settings } = props.status;
  return (
    <>
      {speech.enroll && <Speaker {...props} />}
      {settings.enabled && speech.screen && (
        <>
          <VoiceSwitch
            label="Screen awareness"
            checked={!!settings.screenAware}
            hint="Read the active window when you ask Spark about your screen."
            info={{
              lead: 'Turn on Let agents control other Mac apps to use this feature. Spark reads the focused window on demand and may need Screen Recording or Accessibility permission.',
              items: [
                {
                  label: 'Meetings',
                  text: 'Screen questions are unavailable while recording a meeting.',
                },
              ],
            }}
            standsFor={settings.screenAware ? undefined : ['Local vision']}
            onChange={(screenAware) =>
              void speech
                .update(screenAware ? { screenAware } : { screenAware, localVision: false })
                .then(props.take)
            }
          />
          {settings.screenAware && speech.vision && <Vision {...props} />}
        </>
      )}
    </>
  );
}

export function HandsFreeQuestions({ status, take, speech }: Props & { speech: DesktopSpeech }) {
  return (
    <>
      {' '}
      <VoiceSwitch
        label="Hands-free questions"
        standsFor={status.settings.handsFree ? undefined : ['Longer follow-ups']}
        checked={!!status.settings.handsFree}
        hint={
          status.settings.verifySpeaker
            ? 'Voice ID filters questions. Similar voices or recordings could still match.'
            : 'Anyone nearby can send questions to Ask Spark.'
        }
        info={{
          lead: 'Questions go to your configured AI provider. By default you have eight seconds after an answer to follow up without saying Spark.',
          items: [
            { label: 'Actions', text: 'Hands-free follow-ups cannot approve permission cards.' },
          ],
        }}
        onChange={(handsFree) => void speech.update({ handsFree }).then(take)}
      />
      {status.settings.handsFree && (
        <VoiceSwitch
          label="Longer follow-ups"
          checked={!!status.settings.conversation}
          hint="Listen for 20 seconds after each answer"
          info={{
            lead: 'While Scout glows, nearby speech can go to your AI provider without a wake phrase. Say “end conversation” or press Esc to stop.',
            items: [{ label: 'Mac commands', text: 'Say the wake phrase before a Mac command.' }],
          }}
          onChange={(conversation) => void speech.update({ conversation }).then(take)}
        />
      )}
    </>
  );
}
