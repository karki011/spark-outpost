import type { CampMemoryLine } from '@spark-outpost/contracts';
import { requestChat } from '../../app/chat-request.ts';
import { WarnIcon } from '../../ui/icons.tsx';

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

function Origin({ line }: { line: CampMemoryLine }) {
  const day = DAY.format(new Date(line.createdAt));
  if (line.source === 'project') return <p>From package.json, added {day}.</p>;
  if (line.source === 'user') return <p>You wrote this on {day}.</p>;
  const said =
    line.source === 'agent' ? 'An agent suggested this and you kept it' : 'You said this';
  const chatId = line.conversationId;
  if (!chatId) {
    return (
      <p>
        {said} on {day}, in a chat that is gone.
      </p>
    );
  }
  const title = line.conversationTitle || 'Untitled chat';
  return (
    <p>
      {said} on {day} in{' '}
      <button type="button" className="hlink" onClick={() => requestChat(chatId)}>
        {title}
      </button>
      .
    </p>
  );
}

function NotSent({ line }: { line: CampMemoryLine }) {
  if (line.held) {
    return (
      <p className="cb-warn">
        <WarnIcon />
        <span>
          <b>Not sent.</b> It looks like a password or key.
        </span>
      </p>
    );
  }
  if (!line.paused) return null;
  return (
    <p className="cb-warn">
      <WarnIcon />
      <span>
        <b>Paused.</b> package.json no longer says this, or could not be read, so agents are not
        told.
      </span>
    </p>
  );
}

interface LineNoteProps {
  id: string;
  line: CampMemoryLine;
  top: number;
  removing: boolean;
  onEdit: () => void;
  onRemove: () => void;
  onClose: () => void;
}

export function LineNote(props: LineNoteProps) {
  const { id, line, top, removing, onEdit, onRemove, onClose } = props;
  return (
    <aside
      id={id}
      className="cb-note"
      aria-label="About this sentence"
      style={{ top }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
    >
      <NotSent line={line} />
      <Origin line={line} />
      <div className="cb-acts">
        <button type="button" className="btn line xs" onClick={onEdit}>
          Edit
        </button>
        <button type="button" className="btn line xs" disabled={removing} onClick={onRemove}>
          Remove
        </button>
      </div>
    </aside>
  );
}
