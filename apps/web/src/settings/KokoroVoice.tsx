import { useEffect, useRef, useState } from 'react';
import type { KokoroVoice, VoiceStatus } from '@spark-outpost/contracts';
import { desktopSpeech } from '../voice/speech-bridge.ts';
import { CheckIcon } from '../ui/icons.tsx';

export function KokoroSettings({
  status,
  busy,
  save,
}: {
  status: VoiceStatus;
  busy: boolean;
  save: (voice: KokoroVoice) => void;
}) {
  const [speech] = useState(desktopSpeech);
  const current = status.settings.kokoro;
  const [ready, setReady] = useState(!!current);
  const [working, setWorking] = useState(false);
  const [playing, setPlaying] = useState<KokoroVoice | null>(null);
  const [error, setError] = useState('');
  const active = useRef<symbol | null>(null);
  useEffect(() => {
    let mounted = true;
    if (status.kokoroAvailable)
      void speech
        ?.kokoro?.('status')
        .then((ok) => {
          if (mounted && !active.current) setReady(ok);
        })
        .catch(() => {});
    return () => {
      mounted = false;
      if (active.current) void speech?.kokoro?.('cancel');
    };
  }, [speech, status.kokoroAvailable]);
  if (!speech?.kokoro || !status.kokoroAvailable) return null;
  async function download() {
    if (!speech?.kokoro) return;
    setError('');
    const operation = Symbol();
    active.current = operation;
    setWorking(true);
    setReady(false);
    const ok = await speech.kokoro('install').catch(() => false);
    if (active.current !== operation) return;
    setWorking(false);
    active.current = null;
    if (ok) setReady(true);
    else setError('Download failed. Check your connection and try again.');
  }
  function cancel() {
    active.current = null;
    void speech?.kokoro?.('cancel');
    setWorking(false);
    setPlaying(null);
  }
  async function preview(event: React.MouseEvent<HTMLButtonElement>) {
    const voice = event.currentTarget.value;
    if (voice !== 'heart' && voice !== 'michael') return;
    if (!speech?.kokoro) return;
    if (playing) {
      cancel();
      return;
    }
    setError('');
    const operation = Symbol();
    active.current = operation;
    setPlaying(voice);
    const ok = await speech.kokoro(voice).catch(() => false);
    if (active.current !== operation) return;
    active.current = null;
    setPlaying(null);
    if (!ok) setError('Couldn’t play the preview. Check Voice or verify the files.');
  }
  return (
    <div className="kokoro-settings">
      <div className="reply-voice-line">
        <b>Kokoro</b>
        {ready ? (
          <small>English · On this Mac</small>
        ) : (
          <button
            className="btn sm line"
            type="button"
            disabled={busy}
            onClick={() => (working ? cancel() : void download())}
          >
            {working ? 'Cancel download' : 'Download · 93 MB'}
          </button>
        )}
      </div>
      {!ready && (
        <small>
          {working
            ? 'Downloading and checking the voices…'
            : 'Two English voices. No API key or usage fee.'}
        </small>
      )}
      {ready &&
        (['heart', 'michael'] as const).map((voice) => {
          const name = voice === 'heart' ? 'Heart' : 'Michael';
          return (
            <div key={voice} className="reply-voice-line">
              <span>
                {name}
                <button
                  type="button"
                  className="btn sm ghost"
                  disabled={!status.settings.enabled || busy || (!!playing && playing !== voice)}
                  aria-label={(playing === voice ? 'Stop ' : 'Preview ') + name}
                  value={voice}
                  onClick={preview}
                >
                  {playing === voice ? 'Stop' : 'Preview'}
                </button>
              </span>
              {current === voice ? (
                <span>
                  <CheckIcon />
                  Selected
                </span>
              ) : (
                <button
                  className="btn sm line"
                  type="button"
                  disabled={busy}
                  onClick={() => save(voice)}
                >
                  Use {name}
                </button>
              )}
            </div>
          );
        })}
      {error && <small role="alert">{error}</small>}
      {ready && error && (
        <button
          type="button"
          className="btn sm line"
          disabled={busy}
          onClick={() => void download()}
        >
          Verify and repair
        </button>
      )}
    </div>
  );
}
