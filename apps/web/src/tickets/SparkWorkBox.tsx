import type { InboxTicket, TicketSourceId, TicketStatus } from '@spark-outpost/contracts';
import { MoveProblem, useMoveTicket } from './MoveMenu.tsx';
import { nextStatus } from './ticket-columns.ts';
import { Glyph } from './ticket-icons.tsx';

type Chat = NonNullable<InboxTicket['chat']>;

const HEADLINE: Record<Chat['state'], string> = {
  running: 'Spark is working on this',
  asking: 'Spark is waiting for your answer',
  error: 'The chat for this stopped with an error',
  finished: 'Spark finished its turn',
  idle: 'A chat is open for this',
};

interface SparkWorkBoxProps {
  chat: Chat;
  source: TicketSourceId;
  ticketKey: string;
  sourceName: string;
  status: TicketStatus;
  primary: boolean;
  onOpenChat: (conversationId: string) => void;
}

export function SparkWorkBox(props: SparkWorkBoxProps) {
  const { chat } = props;
  const moving = useMoveTicket(props.source, props.ticketKey, props.sourceName);
  const next = props.source === 'servicenow' ? null : nextStatus(props.status);
  return (
    <section className={`spark-box ${chat.state}`} aria-label="Chat for this ticket">
      <p className="spark-box-h">
        <Glyph name={chat.state === 'error' ? 'warn' : 'chat'} size={14} />
        <b>{HEADLINE[chat.state]}</b>
      </p>
      <p className="spark-box-chat" title={chat.title}>
        {chat.title}
      </p>
      <div className="spark-box-acts">
        <button
          type="button"
          className={props.primary ? 'btn primary sm' : 'btn line sm'}
          onClick={() => props.onOpenChat(chat.conversationId)}
        >
          <Glyph name="chat" />
          {chat.state === 'asking' ? 'Answer in chat' : 'Open chat'}
        </button>
        {next && (
          <button
            type="button"
            className="btn line sm"
            aria-label={`Move to ${next.label} for ${props.ticketKey} in ${props.sourceName}`}
            disabled={moving.pending}
            onClick={() => moving.move(next.status)}
          >
            {moving.pending ? 'Moving…' : `Move to ${next.label}`}
          </button>
        )}
      </div>
      <MoveProblem problem={moving.problem} />
    </section>
  );
}
