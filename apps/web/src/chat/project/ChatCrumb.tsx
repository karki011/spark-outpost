import './chat-crumb.css';
import {
  PLAN_PHASE_WORDS,
  shownChatTitle,
  type ConversationSummary,
} from '@spark-outpost/contracts';
import { ThreadStatusWord } from '../../conversations/ThreadStatusWord.tsx';
import { PlanPhaseWord } from '../plans/PlanPhaseWord.tsx';

interface ChatCrumbProps {
  chat: ConversationSummary | undefined;
  onOpenChat: (conversationId: string) => void;
}

export function ChatCrumb({ chat, onOpenChat }: ChatCrumbProps) {
  const parent = chat?.parent;
  if (!parent) return null;
  const title = shownChatTitle(parent.title);
  return (
    <nav className="sub-crumb" aria-label="Camp conversation">
      <button
        type="button"
        className="sub-crumb-back"
        title={`Back to ${title}`}
        onClick={() => onOpenChat(parent.id)}
      >
        <span aria-hidden="true">‹ </span>
        <span className="sr-only">Back to </span>
        <span className="sub-crumb-name">{title}</span>
      </button>
      <span aria-hidden="true">/</span>
    </nav>
  );
}

export function ChatHeadStatus({ chat }: { chat: ConversationSummary | undefined }) {
  if (chat?.thread) return <ThreadStatusWord status={chat.thread.status} />;
  const phase = chat?.planPhase ?? null;
  return (
    <>
      <span className="sr-only" role="status">
        {phase ? PLAN_PHASE_WORDS[phase] : ''}
      </span>
      {phase && (
        <span aria-hidden="true">
          <PlanPhaseWord phase={phase} />
        </span>
      )}
    </>
  );
}
