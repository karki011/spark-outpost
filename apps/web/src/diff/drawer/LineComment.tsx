import '../../chat/approvals/approval-card.css';
import '../../chat/checkpoints/checkpoint-card.css';
import { useId, type KeyboardEvent } from 'react';
import { NoteForm } from '../../chat/checkpoints/card-parts.tsx';
import { CommentIcon } from '../../ui/icons.tsx';
import { linesLabel, whereLabel, type LineComment, type LineSelection } from './line-selection.ts';

interface LineCommentBarProps {
  path: string;
  selection: LineSelection | null;
  commenting: boolean;
  added: boolean;
  onStart(): void;
  onCancel(): void;
  onAdd(comment: LineComment): void;
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function LineCommentBar({
  path,
  selection,
  commenting,
  added,
  onStart,
  onCancel,
  onAdd,
}: LineCommentBarProps) {
  const titleId = useId();
  if (!selection) {
    return (
      <p className={added ? 'dd-sel shown' : 'dd-sel'} role="status">
        {added ? 'Added to your message.' : ''}
      </p>
    );
  }
  const lines = linesLabel(selection);
  const side = selection.side === 'old' ? ' before the change' : '';
  if (!commenting) {
    return (
      <div className="dd-sel shown">
        <span role="status">
          {capitalized(lines)}
          {side} selected
        </span>
        <button type="button" className="btn sm line" onClick={onStart}>
          <CommentIcon />
          Comment
        </button>
      </div>
    );
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onCancel();
  };
  return (
    <div className="dd-comment">
      <section className="appr" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <h3 id={titleId} className="appr-h">
          <span className="ic">
            <CommentIcon />
          </span>
          <span className="appr-q">
            Comment on {lines}
            {side}
          </span>
        </h3>
        <NoteForm
          label="What should change here?"
          initial=""
          submit="Add to message"
          busy={false}
          onCancel={onCancel}
          onSubmit={(note) =>
            onAdd({ where: whereLabel(path, selection), text: selection.text, note })
          }
        />
      </section>
    </div>
  );
}
