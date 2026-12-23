import './speech.css';
import { useRef } from 'react';
import { BlobScout } from '../brand/BlobScout.tsx';
import { useReducedMotion } from '../ui/motion.ts';
import { useSpeechEvents } from './speech-bridge.ts';
import { MicIcon } from '../ui/icons.tsx';
import type { useDictation } from './use-dictation.ts';

interface MicButtonProps {
  dictation: ReturnType<typeof useDictation>;
  className?: string;
}

export function MicButton({ dictation, className = 'icon-btn' }: MicButtonProps) {
  if (!dictation.available) return null;
  const { state } = dictation;
  const partial = state.phase === 'listening' || state.phase === 'working' ? state.partial : '';
  const label =
    state.phase === 'starting'
      ? 'Starting dictation'
      : state.phase === 'working'
        ? 'Transcribing dictation'
        : dictation.active
          ? 'Stop dictating'
          : 'Dictate';
  const status =
    state.phase === 'starting'
      ? 'Starting dictation…'
      : state.phase === 'working'
        ? 'Working it out…'
        : dictation.active
          ? partial || 'Listening… Esc to cancel'
          : '';
  return (
    <span className="mic-wrap">
      <span className="sr-only" role="status">
        {status}
      </span>
      {dictation.problem && (
        <span className="mic-error" role="alert">
          {dictation.problem}
        </span>
      )}
      <button
        type="button"
        className={`${className} mic-btn`}
        aria-label={label}
        aria-pressed={dictation.active}
        title={label}
        data-listening={dictation.active || undefined}
        onClick={() => dictation.toggle()}
      >
        {dictation.active ? (
          <MicScout listeningId={state.phase === 'listening' ? state.id : undefined} />
        ) : (
          <MicIcon />
        )}
      </button>
    </span>
  );
}

function MicScout({ listeningId }: { listeningId: string | undefined }) {
  const reduced = useReducedMotion();
  return (
    <span className="mic-scout" aria-hidden="true">
      {listeningId && !reduced && <LevelGlow key={listeningId} id={listeningId} />}
      <BlobScout size={18} />
    </span>
  );
}

function LevelGlow({ id }: { id: string }) {
  const glow = useRef<HTMLSpanElement>(null);
  useSpeechEvents((event) => {
    if (event.kind !== 'level' || event.id !== id || document.hidden) return;
    glow.current?.style.setProperty('--mic-level', String(Math.max(0, Math.min(1, event.level))));
  });
  return <span ref={glow} className="mic-glow" />;
}
