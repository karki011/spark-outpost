import './polish.css';
import '../../../ui/keys.css';
import { useEffect, useRef } from 'react';
import type { ProviderId } from '@spark-outpost/contracts';
import { SparkleIcon } from '../../../ui/icons.tsx';
import { usePaneFocused } from '../../split/chat-pane.ts';
import { useRemoteClient } from '../../../phone/use-remote-client.ts';
import { isPolishKey, usePolish, type Polish } from './use-polish.ts';

const POLISH_KEYS = '⌃⌘P';

interface PolishButtonProps {
  draft: string;
  provider: ProviderId | null;
  input: React.RefObject<HTMLTextAreaElement | null>;
}

function inAnotherDialog(target: EventTarget | null, input: HTMLElement | null): boolean {
  const dialog = target instanceof Element ? target.closest('[role="dialog"]') : null;
  return dialog !== null && !dialog.contains(input);
}

function usePolishKey(polish: Polish, focused: boolean, input: PolishButtonProps['input']) {
  const latest = useRef(polish);
  useEffect(() => {
    latest.current = polish;
  });
  useEffect(() => {
    if (!focused) return;
    const onKey = (event: KeyboardEvent) => {
      const current = latest.current;
      if (event.key === 'Escape' && current.state.phase === 'working') {
        if (inAnotherDialog(event.target, input.current)) return;
        event.preventDefault();
        event.stopPropagation();
        current.stop();
        return;
      }
      if (!isPolishKey(event) || !current.canPolish) return;
      event.preventDefault();
      current.start();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [focused, input]);
}

function typesIntoDraft(event: React.KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey) return !event.altKey && event.key.toLowerCase() === 'v';
  if (event.key === ' ' && event.target instanceof HTMLButtonElement) return false;
  return event.key.length === 1 || event.key === 'Backspace' || event.key === 'Delete';
}

function PolishPanel({ polish, focused }: { polish: Polish; focused: boolean }) {
  const confirmButton = useRef<HTMLButtonElement>(null);
  const { state } = polish;
  const owned = useRef(focused);
  useEffect(() => {
    owned.current = focused;
  });
  useEffect(() => {
    if (state.phase === 'ready' && owned.current) confirmButton.current?.focus();
  }, [state.phase]);
  if (state.phase === 'idle') return null;
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (typesIntoDraft(event)) {
      polish.editInstead();
      return;
    }
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    polish.stop();
  };
  return (
    <div className="mpop polishpop open" onKeyDown={onKeyDown}>
      <div className="polish-head">
        <SparkleIcon />
        <b>{state.phase === 'failed' ? 'Polish failed' : 'Polished draft'}</b>
        <small>Not sent · not in the chat</small>
      </div>
      {state.phase === 'working' && (
        <p className="polish-working" role="status">
          Polishing…{' '}
          <span className="keys">
            <kbd>Esc</kbd>
          </span>{' '}
          to stop
        </p>
      )}
      {state.phase === 'failed' && (
        <p className="polish-error" role="alert">
          {state.message}
        </p>
      )}
      {state.phase === 'ready' && (
        <>
          <div className="polish-text" role="status">
            {state.result.text}
          </div>
          {state.result.questions.length > 0 && (
            <ul className="polish-questions" aria-label="Check these">
              {state.result.questions.map((question) => (
                <li key={question}>{question}</li>
              ))}
            </ul>
          )}
        </>
      )}
      <div className="polish-actions">
        {state.phase === 'ready' && (
          <button ref={confirmButton} type="button" className="btn sm primary" onClick={polish.use}>
            Use this
          </button>
        )}
        <button type="button" className="btn sm" onClick={polish.stop}>
          {state.phase === 'ready' ? 'Keep mine' : state.phase === 'working' ? 'Stop' : 'Close'}
        </button>
        {state.phase !== 'working' && (
          <button
            type="button"
            className="btn sm ghost"
            disabled={!polish.canPolish}
            onClick={polish.start}
          >
            Regenerate
          </button>
        )}
        {state.phase === 'ready' && (
          <small className="polish-meta">
            {[state.result.model, `${(state.result.ms / 1000).toFixed(1)} s`]
              .filter(Boolean)
              .join(' · ')}
          </small>
        )}
      </div>
    </div>
  );
}

export function PolishButton(props: PolishButtonProps) {
  const { session } = useRemoteClient();
  return session && !session.remote ? <MacPolishButton {...props} /> : null;
}

function MacPolishButton({ draft, provider, input }: PolishButtonProps) {
  const polish = usePolish(draft, provider, input);
  const focused = usePaneFocused();
  usePolishKey(polish, focused, input);
  const working = polish.state.phase === 'working';
  const again = polish.again && polish.canPolish && !working;
  const label = `${again ? 'Polish again' : 'Polish draft'} (${POLISH_KEYS})`;
  return (
    <>
      <PolishPanel polish={polish} focused={focused} />
      <button
        type="button"
        className={again ? 'btn sm ghost polish-btn' : 'icon-btn polish-btn'}
        aria-label={label}
        title={label}
        aria-busy={working || undefined}
        disabled={!polish.canPolish && !working}
        onClick={working ? polish.stop : polish.start}
      >
        <SparkleIcon />
        {again && 'Polish again'}
      </button>
    </>
  );
}
