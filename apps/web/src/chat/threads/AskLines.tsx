import './threads.css';
import type { ChatAsk } from '@spark-outpost/contracts';
import { SentBySpark } from '../automated/AutomatedTurn.tsx';
import { receivedLine, turnAskLines, type AskLine } from './ask-lines.ts';
import { useThreadStatus } from '../../tasks/use-threads.ts';
import { ReceivedMessage } from './ReceivedMessage.tsx';
import { ReportBlock } from './ReportBlock.tsx';
import { SuggestionCard } from './SuggestedThreads.tsx';

interface LineProps {
  line: AskLine;
  from: ChatAsk['from'] | undefined;
  onOpenChat: (conversationId: string) => void;
}

function Line({ line, from, onOpenChat }: LineProps) {
  const status = useThreadStatus(line.campChatId, line.report ? (from?.id ?? null) : null);
  if (line.report && from) {
    return (
      <ReportBlock
        from={from}
        report={line.report}
        currentStatus={status}
        suggestions={line.suggestions}
        campChatId={line.campChatId}
        onOpenChat={onOpenChat}
      />
    );
  }
  if (line.side === 'received' && line.suggestions.length > 0 && from) {
    return (
      <SuggestionCard
        from={from}
        suggestions={line.suggestions}
        campChatId={line.campChatId}
        onOpenChat={onOpenChat}
      />
    );
  }
  if (line.side === 'received') return <ReceivedMessage heading={line.heading} body={line.body} />;
  return (
    <div className="sc-ask" data-side={line.side}>
      <SentBySpark text={line.body} label={line.text} />
      {line.note && <p className="sc-ask-note">{line.note}</p>}
    </div>
  );
}

interface SteeredAskLinesProps {
  steered: readonly ChatAsk[];
  asks: readonly ChatAsk[];
  onOpenChat: (conversationId: string) => void;
}

export function SteeredAskLines({ steered, asks, onOpenChat }: SteeredAskLinesProps) {
  return (
    <div className="sc-asks">
      {steered.map((ask) => (
        <Line key={ask.id} line={receivedLine(ask, asks)} from={ask.from} onOpenChat={onOpenChat} />
      ))}
    </div>
  );
}

interface AskLinesProps {
  asks: readonly ChatAsk[] | undefined;
  chatId: string;
  runIds: readonly string[];
  steeredShown?: boolean;
  onOpenChat: (conversationId: string) => void;
}

export function AskLines({ asks, chatId, runIds, steeredShown, onOpenChat }: AskLinesProps) {
  const groups = turnAskLines(asks, chatId, runIds, steeredShown);
  if (groups.length === 0) return null;
  const fromOf = (id: string) => asks?.find((ask) => ask.id === id)?.from;
  return (
    <div className="sc-asks">
      {groups.map((group) => {
        const lines = group.lines.map((line) => (
          <Line key={line.id} line={line} from={fromOf(line.id)} onOpenChat={onOpenChat} />
        ));
        return group.summary ? (
          <details key={group.key} className="sc-exchanges">
            <summary>{group.summary}</summary>
            <div className="sc-exchanges-b">{lines}</div>
          </details>
        ) : (
          <div key={group.key}>{lines}</div>
        );
      })}
    </div>
  );
}
