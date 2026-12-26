import './suggested.css';
import { useLayoutEffect, useRef, useState } from 'react';
import type { MemoryCommandResult, SuggestedLine } from '@spark-outpost/contracts';
import { requestChat } from '../../app/chat-request.ts';
import { AskIcon, WarnIcon } from '../../ui/icons.tsx';
import { CodeText } from '../camp/CodeText.tsx';
import { NOT_TOLD, READ_OUTSIDE, notKeptWords } from './suggested-words.ts';
import { useDecideSuggested } from './use-suggested.ts';

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

export const suggestedId = (id: string) => `suggested-line-${id}`;

function Origin({ line }: { line: SuggestedLine }) {
  const day = DAY.format(new Date(line.createdAt));
  const chatId = line.conversationId;
  if (!chatId) return <p>An agent suggested this on {day}, in a chat that is gone.</p>;
  return (
    <p>
      An agent suggested this on {day} in{' '}
      <button type="button" className="hlink" onClick={() => requestChat(chatId)}>
        {line.conversationTitle || 'Untitled chat'}
      </button>
      .
    </p>
  );
}

interface SuggestedSentenceProps {
  campId: string | null;
  line: SuggestedLine;
  text: string;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  onKept: (result: MemoryCommandResult) => void;
  onDismissed: () => void;
  onGone: (words: string) => void;
}

export function SuggestedSentence(props: SuggestedSentenceProps) {
  const { campId, line, text, selected, onSelect, onKept, onDismissed, onGone } = props;
  const [top, setTop] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const sentence = useRef<HTMLSpanElement>(null);
  const { keep, dismiss } = useDecideSuggested(campId, {
    onKept: (result) => {
      const why = notKeptWords(result);
      setProblem(why);
      if (!why) onKept(result);
    },
    onDismissed,
    onFailed: (error) => setProblem(error.message),
    onGone,
  });
  const busy = keep.isPending || dismiss.isPending;
  const noteId = `${suggestedId(line.id)}-note`;

  useLayoutEffect(() => {
    if (selected) setTop(sentence.current?.offsetTop ?? 0);
  }, [selected, text]);

  return (
    <>
      <span
        ref={sentence}
        id={suggestedId(line.id)}
        className="cb-sentence ms-sentence"
        role="button"
        tabIndex={0}
        aria-expanded={selected}
        aria-controls={selected ? noteId : undefined}
        onClick={() => onSelect(!selected)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && selected) onSelect(false);
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          onSelect(!selected);
        }}
      >
        <CodeText text={text} />
        <span className="cb-flag ms-flag">
          <AskIcon /> Suggested
        </span>
      </span>{' '}
      {selected && (
        <aside
          id={noteId}
          className="cb-note"
          aria-label="About this suggestion"
          style={{ top }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            onSelect(false);
            sentence.current?.focus();
          }}
        >
          {line.readOutside && (
            <p className="cb-warn">
              <WarnIcon />
              <span>
                <b>Check it first.</b> {READ_OUTSIDE}
              </span>
            </p>
          )}
          <Origin line={line} />
          <p>{NOT_TOLD}</p>
          <div className="cb-acts">
            <button
              type="button"
              className="btn primary xs"
              aria-label={`Keep: ${line.text}`}
              disabled={busy}
              onClick={() => keep.mutate(line.id)}
            >
              Keep
            </button>
            <button
              type="button"
              className="btn line xs"
              aria-label={`Dismiss: ${line.text}`}
              disabled={busy}
              onClick={() => dismiss.mutate(line.id)}
            >
              Dismiss
            </button>
          </div>
          {problem && (
            <p className="cb-problem" role="alert">
              {problem}
            </p>
          )}
        </aside>
      )}
    </>
  );
}
