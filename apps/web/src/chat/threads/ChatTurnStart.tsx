import {
  SPARK_NOTE_LINE,
  fromChatLine,
  type ConversationDetail,
  type Message,
} from '@spark-outpost/contracts';
import { useThreadStatus, useThreads } from '../../tasks/use-threads.ts';
import { SentBySpark } from '../automated/AutomatedTurn.tsx';
import { receivedLabel, turnStartAsk } from './ask-lines.ts';
import { ReportBlock } from './ReportBlock.tsx';
import { SuggestionCard } from './SuggestedThreads.tsx';
import { TaskCard } from './TaskCard.tsx';

interface ThreadTaskProps {
  detail: ConversationDetail;
  parentTitle: string;
  task: string;
}

function ThreadTask({ detail, parentTitle, task }: ThreadTaskProps) {
  const chat = detail.conversation;
  const rows = useThreads(chat.parent?.id);
  return (
    <TaskCard
      parentTitle={parentTitle}
      task={task}
      row={rows.data?.find((row) => row.id === chat.id)}
      branch={chat.branch ?? null}
    />
  );
}

interface ChatTurnStartProps {
  detail: ConversationDetail;
  fromChat: string;
  sparkNote: boolean;
  message: Message;
  onOpenChat: (conversationId: string) => void;
}

export function ChatTurnStart({
  detail,
  fromChat,
  sparkNote,
  message,
  onOpenChat,
}: ChatTurnStartProps) {
  const ask = turnStartAsk(detail.asks, detail.conversation.id, message.id);
  const status = useThreadStatus(ask?.to.id, ask?.kind === 'report' ? ask.from.id : null);
  if (ask?.kind === 'task') {
    return <ThreadTask detail={detail} parentTitle={ask.from.title} task={message.content} />;
  }
  if (ask?.kind === 'report' && ask.report) {
    return (
      <ReportBlock
        from={ask.from}
        report={ask.report}
        currentStatus={status}
        suggestions={ask.suggestions}
        campChatId={ask.to.id}
        onOpenChat={onOpenChat}
      />
    );
  }
  if (ask?.kind === 'suggestion' && ask.suggestions.length > 0) {
    return (
      <SuggestionCard
        from={ask.from}
        suggestions={ask.suggestions}
        campChatId={ask.to.id}
        onOpenChat={onOpenChat}
      />
    );
  }
  const line = sparkNote ? SPARK_NOTE_LINE : fromChatLine(fromChat, message.content);
  const label = ask ? receivedLabel(ask, detail.asks ?? []) : `${line} · not your message`;
  return <SentBySpark text={message.content} label={label} />;
}
