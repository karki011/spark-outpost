import { useId, useRef, useState } from 'react';
import { KokoroSettings } from './KokoroVoice.tsx';
import type { KokoroVoice, VoiceStatus } from '@spark-outpost/contracts';
import { ModalFrame } from '../ui/ModalFrame.tsx';
import { CheckIcon, XIcon } from '../ui/icons.tsx';
import { desktopSpeech, useSpeechStatusState } from '../voice/speech-bridge.ts';
import { SettingRow } from './SettingRow.tsx';
import './reply-voice.css';

interface ReplyVoiceProps {
  status: VoiceStatus;
  take: (next: VoiceStatus) => void;
  provider?: boolean;
}

export function VoiceService() {
  const [status, take] = useSpeechStatusState();
  if (!status?.supported) return null;
  return (
    <section className="spark-group">
      <h4>Voice services</h4>
      <ReplyVoice provider status={status} take={take} />
    </section>
  );
}

export function ReplyVoice({ status, take, provider = false }: ReplyVoiceProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const active = status.cloudConfigured && status.settings.elevenLabs;
  const label = provider ? 'ElevenLabs' : 'Reply voice';
  const action = provider
    ? status.cloudConfigured
      ? 'Manage'
      : 'Connect'
    : active
      ? 'ElevenLabs'
      : status.settings.kokoro
        ? 'Kokoro'
        : 'Mac voice';
  return (
    <SettingRow
      label={label}
      hintId={id}
      inline
      standsFor={provider ? undefined : ['ElevenLabs', 'Kokoro']}
      hint={
        provider
          ? status.cloudConfigured
            ? 'Key saved on this Mac for spoken replies.'
            : 'Optional voice for Assistant replies.'
          : status.kokoroAvailable
            ? 'Kokoro, Mac voice or ElevenLabs'
            : 'Mac voice or ElevenLabs'
      }
    >
      <button
        ref={button}
        type="button"
        className="btn sm line"
        aria-haspopup="dialog"
        aria-describedby={id}
        aria-label={label + ', ' + action}
        onClick={() => setOpen(true)}
      >
        {action}
      </button>
      {open && (
        <VoiceSheet
          status={status}
          take={take}
          close={() => {
            setOpen(false);
            button.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </SettingRow>
  );
}

function VoiceSheet({ status, take, close }: ReplyVoiceProps & { close: () => void }) {
  const id = useId();
  const [key, setKey] = useState('');
  const [voiceId, setVoice] = useState(status.settings.voiceId ?? 'JBFqnCBsd6RMkjVDRZzb');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = status.cloudConfigured && status.settings.elevenLabs;
  async function save(elevenLabs: boolean, apiKey?: string, kokoro?: KokoroVoice) {
    if (busy) return;
    setBusy(true);
    setError(false);
    const next = await desktopSpeech()
      ?.update({
        elevenLabs,
        ...(kokoro ? { kokoro } : status.settings.kokoro && apiKey !== '' ? { kokoro: null } : {}),
        ...(apiKey !== undefined && { apiKey }),
        ...(elevenLabs && { voiceId }),
      })
      .catch(() => null);
    if (next) {
      take(next);
      close();
      return;
    }
    setKey('');
    setError(true);
    setBusy(false);
  }
  return (
    <ModalFrame
      className="reply-voice"
      labelledBy={id}
      describedBy={id + '-description'}
      busy={busy}
      onClose={close}
      failure={error ? 'Couldn’t save. Check the key and unlock this Mac.' : null}
      footClassName="reply-voice-actions"
      foot={
        <>
          {status.cloudConfigured && (
            <button
              type="button"
              className="btn sm ghost"
              disabled={busy}
              onClick={() => void save(false, '')}
            >
              Forget key
            </button>
          )}
          <button type="button" className="btn sm line" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button
            className="btn sm primary"
            type="submit"
            form={id + '-form'}
            disabled={busy || (!status.cloudConfigured && !key.trim())}
          >
            Save and enable
          </button>
        </>
      }
    >
      <div className="reply-voice-line">
        <h3 id={id}>Reply voice</h3>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close reply voice"
          disabled={busy}
          onClick={close}
        >
          <XIcon />
        </button>
      </div>
      <p id={id + '-description'}>
        Local voices work offline after setup. ElevenLabs receives reply text and may charge for
        usage. Spark uses Mac voice if the selected voice is unavailable.
      </p>
      {(!status.settings.enabled || !status.settings.speakAnswers) && (
        <p>Turn on Voice and Speak answers in Assistant to hear replies.</p>
      )}
      <KokoroSettings status={status} busy={busy} save={(v) => void save(false, undefined, v)} />
      <div className="reply-voice-line">
        <b>Mac voice</b>
        {active || status.settings.kokoro ? (
          <button
            type="button"
            className="btn sm line"
            disabled={busy}
            onClick={() => void save(false)}
          >
            Use Mac voice
          </button>
        ) : (
          <span>
            <CheckIcon /> Selected
          </span>
        )}
      </div>
      <div className="reply-voice-line">
        <b>ElevenLabs</b>
        {active ? (
          <span>
            <CheckIcon /> Selected
          </span>
        ) : (
          <span>Flash v2.5</span>
        )}
      </div>
      <form
        id={id + '-form'}
        onSubmit={(event) => {
          event.preventDefault();
          void save(true, key.trim() || undefined);
        }}
      >
        <label>
          API key
          <input
            className="inp"
            aria-label="ElevenLabs API key"
            type="password"
            autoComplete="off"
            data-autofocus
            placeholder={status.cloudConfigured ? 'Replace API key' : 'API key'}
            disabled={busy}
            maxLength={512}
            required={!status.cloudConfigured}
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
          <small>
            {status.cloudConfigured
              ? 'Key saved. Leave blank to keep it.'
              : 'Your key is encrypted on this Mac.'}
          </small>
        </label>
        <label>
          ElevenLabs voice ID
          <input
            className="inp"
            aria-label="ElevenLabs voice ID"
            required
            pattern="[A-Za-z0-9_\-]{1,80}"
            maxLength={80}
            disabled={busy}
            value={voiceId}
            onChange={(event) => setVoice(event.target.value)}
          />
          <small>Chooses the speaking voice. Voice ID for speaker verification is separate.</small>
        </label>
      </form>
    </ModalFrame>
  );
}
