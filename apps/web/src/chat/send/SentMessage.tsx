import type { CrewMember, Message } from '@spark-outpost/contracts';
import { SparkTag } from '../../teammates/SparkCrewFace.tsx';
import { MessageAttachments } from '../attachments/MessageAttachments.tsx';
import { LinkCards } from '../link-cards/LinkCards.tsx';
import { MessageActions } from '../message-actions/MessageActions.tsx';
import { QuotedText } from '../quotes/QuotedText.tsx';
import { useContinuedEntrance } from './shown-sends.ts';

interface SentMessageProps {
  message: Message;
  handedTo: readonly CrewMember[];
}

export function SentMessage({ message, handedTo }: SentMessageProps) {
  const entrance = useContinuedEntrance(message.id);
  return (
    <div className="msg me" data-message-id={message.id} style={entrance}>
      <MessageAttachments attachments={message.attachments} />
      {message.content && (
        <>
          <div className="bubble">
            <QuotedText text={message.content} />
          </div>
          <LinkCards text={message.content} />
          <MessageActions
            text={message.content}
            createdAt={message.createdAt}
            copyLabel="Copy message"
            side="user"
          />
        </>
      )}
      {handedTo.length > 0 && (
        <p className="msg-sparks">
          Handed to
          {handedTo.map((member) => (
            <SparkTag
              key={member.runId}
              sparkId={member.spark?.id ?? ''}
              name={member.name}
              role={member.spark?.role ?? ''}
            />
          ))}
        </p>
      )}
    </div>
  );
}
