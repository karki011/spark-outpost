import './received-message.css';
import { useId, useState } from 'react';
import { CommentIcon } from '../../ui/icons.tsx';
import { sentForDisplay } from '../automated/automated-model.ts';
import { ReviewMarkdown } from '../markdown/ReviewMarkdown.tsx';
import { usePaneId } from '../split/chat-pane.ts';
import { NOT_YOURS } from './ask-lines.ts';

const LINES_SHOWN = 5;
const CHARS_SHOWN = 400;

export function isLongMessage(body: string): boolean {
  const text = body.trim();
  return text.length > CHARS_SHOWN || text.split('\n').length > LINES_SHOWN;
}

interface ReceivedMessageProps {
  heading: string;
  body: string;
}

export function ReceivedMessage({ heading, body }: ReceivedMessageProps) {
  const bodyId = usePaneId(useId());
  const [open, setOpen] = useState(false);
  const long = isLongMessage(body);
  return (
    <section className="rcv" aria-label={`${heading}, ${NOT_YOURS}`}>
      <p className="rcv-from">
        <CommentIcon />
        <span>
          {heading} · {NOT_YOURS}
        </span>
      </p>
      <div className="rcv-card">
        <div id={bodyId} className="rcv-body" data-clipped={long && !open}>
          <ReviewMarkdown text={sentForDisplay(body)} />
        </div>
        {long && (
          <button
            type="button"
            className="btn ghost xs rcv-more"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Show less' : 'Show more'}
          </button>
        )}
      </div>
    </section>
  );
}
