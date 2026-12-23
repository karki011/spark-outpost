import './paper.css';
import { useId, useRef, useState, useLayoutEffect } from 'react';
import type { Project, ProviderId } from '@spark-outpost/contracts';
import { PolishButton } from '../chat/composer/polish/PolishButton.tsx';
import { ModalFrame } from '../ui/ModalFrame.tsx';
import { MicButton } from './MicButton.tsx';
import { cleanPaperText } from './paper-text.ts';
import { useVoicePressTarget } from './press-target.ts';
import { useDictationDraft } from './use-dictation-draft.ts';

interface PaperProps {
  id: string;
  projects: Project[];
  provider: ProviderId | null;
  draft: string;
  change: (value: string) => void;
  onClose: () => void;
}

export function PaperEditor({ id, projects, provider, draft, change, onClose }: PaperProps) {
  const title = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const focus = () => input.current?.focus();
  const voice = useDictationDraft(draft, change, 'paper-' + id, focus);
  const mic = voice.dictation;
  const [review, setReview] = useState<{ source: string; result: string } | null>(null);
  if (review && review.source !== draft) setReview(null);
  useVoicePressTarget(
    (holdId) => {
      if (!review) mic.toggle(holdId);
    },
    mic.available,
    input,
  );
  const value = review?.result ?? voice.value;
  const count = value.match(/\S+/g)?.length ?? 0;
  useLayoutEffect(() => {
    const area = input.current;
    if (area && mic.active) area.scrollTop = area.scrollHeight;
  }, [value, mic.active]);
  const preview = () => {
    focus();
    setReview({
      source: draft,
      result: cleanPaperText(
        draft,
        projects.map((p) => p.name),
      ),
    });
  };
  const finish = (apply: boolean) => {
    if (apply && review && review.source === draft) change(review.result);
    setReview(null);
    focus();
  };
  return (
    <ModalFrame
      className="spark-paper paper-editor"
      labelledBy={title}
      onClose={review ? () => finish(false) : onClose}
      dismissible={!mic.active}
      footClassName="paper-foot"
      foot={
        review ? (
          <>
            <button className="btn sm ghost" type="button" onClick={() => finish(false)}>
              Keep original
            </button>
            {review.result !== draft && (
              <button className="btn sm primary" type="button" onClick={() => finish(true)}>
                Use edits
              </button>
            )}
          </>
        ) : (
          <>
            <MicButton dictation={mic} />
            {!mic.active && <PolishButton draft={draft} input={input} provider={provider} />}
            {mic.active ? (
              <span>
                {mic.state.phase === 'working'
                  ? 'Transcribing…'
                  : mic.state.phase === 'starting'
                    ? 'Starting…'
                    : 'Listening…'}
              </span>
            ) : (
              <button
                className="btn sm ghost"
                type="button"
                disabled={!draft.trim()}
                onClick={preview}
                title="Preview local edits to filler words, project names and PR numbers"
              >
                Clean up
              </button>
            )}
            <button
              className="btn sm primary"
              type="button"
              disabled={mic.active}
              onClick={onClose}
            >
              Back to chat
            </button>
          </>
        )
      }
    >
      <header>
        <h2 id={title}>Spark Paper</h2>
        <span>
          {count} {count === 1 ? 'word' : 'words'}
        </span>
      </header>
      {review && (
        <div role="status">
          {review.result === draft ? 'No edits suggested' : 'Preview · Local edits'}
        </div>
      )}
      <textarea
        ref={input}
        data-autofocus
        aria-label="Chat draft"
        readOnly={!!review}
        placeholder={mic.available ? 'Start writing or dictate…' : 'Start writing…'}
        value={value}
        onChange={(e) => voice.change(e.target.value)}
      />
    </ModalFrame>
  );
}
