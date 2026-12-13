import './chat-crumb.css';
import {
  PLAN_PHASE_WORDS,
  campChatTitle,
  shownChatTitle,
  type ConversationSummary,
  type Project,
} from '@spark-outpost/contracts';
import { ThreadStatusWord } from '../../conversations/ThreadStatusWord.tsx';
import { PlanPhaseWord } from '../plans/PlanPhaseWord.tsx';
import { repoSummary } from './repo-list.ts';

interface ChatCrumbProps {
  chat: ConversationSummary | undefined;
  repos: readonly Project[];
  onOpenChat: (conversationId: string) => void;
}

export function ChatCrumb({ chat, repos, onOpenChat }: ChatCrumbProps) {
  const parent = chat?.parent;
  if (parent) {
    const title = campChatTitle(shownChatTitle(parent.title));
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
  if (repos.length === 0) return null;
  return (
    <span className="crumb" title={repos.map((repo) => repo.rootPath).join('\n')}>
      {repoSummary(repos.map((repo) => repo.name))} /
    </span>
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
