import './chat-crumb.css';
import {
  PLAN_PHASE_WORDS,
  shownChatTitle,
  type ConversationSummary,
} from '@spark-outpost/contracts';
import { PlanPhaseWord } from '../plans/PlanPhaseWord.tsx';
import { ThreadStatusMenu } from './ThreadStatusMenu.tsx';
import { ThreadSwitcher } from './ThreadSwitcher.tsx';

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

export function ChatHeadStatus({ chat, onOpenChat }: ChatCrumbProps) {
  if (chat?.thread) {
    return (
      <div className="thread-head">
        <ThreadSwitcher chat={chat} onOpenChat={onOpenChat} />
        <ThreadStatusMenu chat={chat} />
      </div>
    );
  }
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
