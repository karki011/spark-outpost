import './memory-note.css';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { WarnIcon } from '../ui/icons.tsx';
import { MemoryReceipt } from './MemoryReceipt.tsx';
import { openMemoryPage } from './memory-route.ts';
import { rejectionWords } from './memory-words.ts';
import type { MemoryCommands } from './use-memory-command.ts';

const ABOUT_ME = 'about_me';

interface MemoryCommandNoteProps {
  memory: MemoryCommands;
  conversationId?: string | null;
  onSendAsMessage: (submitted: string) => void;
}

export function MemoryCommandNote(props: MemoryCommandNoteProps) {
  const { memory, conversationId = null, onSendAsMessage } = props;
  const { notice } = memory;
  if (!notice) return null;
  if (notice.kind === 'receipt') {
    return (
      <MemoryReceipt
        key={notice.result.operationId}
        receipt={notice.result}
        conversationId={conversationId}
      />
    );
  }
  if (notice.kind === 'refused') {
    return (
      <p className="memory-note" role="status">
        <WarnIcon />
        <span>{notice.words}</span>
        {notice.openMemory && (
          <button type="button" className="btn line xs" onClick={openMemoryPage}>
            Open Memory
          </button>
        )}
      </p>
    );
  }
  if (notice.kind === 'renamed' || notice.kind === 'failed') {
    return (
      <p className="memory-note" role="status">
        <WarnIcon />
        <span>
          {notice.kind === 'failed'
            ? notice.words
            : `That ${notice.attempt.target.kind === 'camp' ? 'camp' : 'Spark'} is now called ${notice.name}. Nothing was saved.`}
        </span>
        <button type="button" className="btn line xs" disabled={memory.busy} onClick={memory.again}>
          {notice.kind === 'failed' ? 'Try again' : `Save to ${notice.name}`}
        </button>
      </p>
    );
  }
  const picks = notice.reason === 'unknown_name' || notice.reason === 'several_names';
  return (
    <div className="memory-note" role="status">
      <WarnIcon />
      <span>{rejectionWords(notice.reason)}</span>
      {picks && (
        <ChoicePicker
          label="Save to"
          placeholder="Save to…"
          showNote={false}
          disabled={memory.busy}
          choices={[
            ...memory.sparks.map((spark) => ({ id: spark.id, label: spark.name })),
            { id: ABOUT_ME, label: 'About me' },
          ]}
          value=""
          onChange={(id) => {
            const spark = memory.sparks.find((entry) => entry.id === id);
            memory.saveTo(spark ? { id: spark.id, name: spark.name } : ABOUT_ME);
          }}
        />
      )}
      <button
        type="button"
        className="btn line xs"
        onClick={() => onSendAsMessage(notice.submitted)}
      >
        Send as a message
      </button>
    </div>
  );
}
