import './send.css';
import type { Message } from '@spark-outpost/contracts';
import { MessageAttachments } from '../attachments/MessageAttachments.tsx';
import { QuotedText } from '../quotes/QuotedText.tsx';
import type { PendingSend } from './send-state.ts';
import { useShownSends } from './shown-sends.ts';
import type { ChatSends } from './use-chat-send.ts';

function SendStatus({ send, sends }: { send: PendingSend; sends: ChatSends }) {
  if (send.phase === 'starting' || send.phase === 'accepted') {
    return (
      <p className="send-status" role="status">
        {send.phase === 'accepted' ? 'Sent' : 'Starting…'}
      </p>
    );
  }
  const canEdit = send.phase === 'failed' && send.message.attachments.length === 0;
  return (
    <p className="send-status send-problem" role="alert">
      <span>
        {send.phase === 'slow'
          ? 'Still waiting for Spark to confirm receipt.'
          : `Not sent. ${send.error ?? 'The server could not be reached.'}`}
      </span>
      <button type="button" className="send-action" onClick={() => sends.retry(send.message)}>
        Retry
      </button>
      {canEdit && (
        <button type="button" className="send-action" onClick={() => sends.edit(send.message)}>
          Edit
        </button>
      )}
    </p>
  );
}

interface PendingSendsProps {
  sends: ChatSends;
  messages: readonly Message[];
}

export function PendingSends({ sends, messages }: PendingSendsProps) {
  useShownSends(sends.pending, messages);
  return sends.pending.map((send) => (
    <div key={send.message.id} className="msg me" data-send={send.phase}>
      <MessageAttachments attachments={send.message.attachments} />
      {send.message.content && (
        <div className="bubble pending">
          <QuotedText text={send.message.content} />
        </div>
      )}
      <SendStatus send={send} sends={sends} />
    </div>
  ));
}
