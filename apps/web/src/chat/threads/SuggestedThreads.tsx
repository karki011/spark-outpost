import {
  REPORT_FOR,
  shownChatTitle,
  SUGGESTED_THREADS,
  SUGGESTION_FOOTER,
  suggestionStartedWords,
  type ThreadSuggestion,
} from '@spark-outpost/contracts';
import { useOpenThread } from '../split/open-thread.ts';
import { useStartSuggestion } from '../../tasks/use-threads.ts';
import { InlineMarkdown } from '../markdown/InlineMarkdown.tsx';
import { Button } from '../../ui/Button.tsx';

interface StartProps {
  campChatId: string;
  suggestion: ThreadSuggestion;
}

function StartThread({ campChatId, suggestion }: StartProps) {
  const start = useStartSuggestion(campChatId);
  const refused = start.data?.notStarted ?? (start.isError ? start.error.message : null);
  return (
    <>
      <Button
        tone="line"
        small
        disabled={start.isPending}
        aria-label={`Start thread: ${suggestion.title}`}
        onClick={() => start.mutate(suggestion.id)}
      >
        {start.isPending ? 'Starting…' : 'Start thread'}
      </Button>
      {refused && (
        <p className="sc-suggest-note" role="alert">
          {refused}
        </p>
      )}
    </>
  );
}

interface OpenStartedProps {
  threadId: string;
  campChatId: string | null;
  onOpenChat: (conversationId: string) => void;
}

function OpenStarted({ threadId, campChatId, onOpenChat }: OpenStartedProps) {
  const openThread = useOpenThread(campChatId, onOpenChat);
  return (
    <button type="button" className="sc-link" onClick={() => openThread(threadId)}>
      Open ›
    </button>
  );
}

interface StartedProps {
  campChatId: string | null;
  suggestion: ThreadSuggestion;
  onOpenChat?: ((conversationId: string) => void) | undefined;
}

function Started({ suggestion, campChatId, onOpenChat }: StartedProps) {
  const words = suggestionStartedWords(suggestion);
  const thread = suggestion.thread;
  if (!thread) return <span className="sc-suggest-state">{words} · its chat is gone</span>;
  return (
    <span className="sc-suggest-state">
      {words}
      {onOpenChat && (
        <>
          {' · '}
          <OpenStarted threadId={thread.id} campChatId={campChatId} onOpenChat={onOpenChat} />
        </>
      )}
    </span>
  );
}

interface SuggestedThreadsProps {
  suggestions: readonly ThreadSuggestion[];
  campChatId: string | null;
  onOpenChat?: ((conversationId: string) => void) | undefined;
}

export function SuggestedThreads({ suggestions, campChatId, onOpenChat }: SuggestedThreadsProps) {
  if (suggestions.length === 0) return null;
  return (
    <ul className="sc-suggest" aria-label={SUGGESTED_THREADS}>
      {suggestions.map((suggestion) => (
        <li key={suggestion.id}>
          <div className="sc-suggest-text">
            <strong>{suggestion.title}</strong>
            {suggestion.line && <InlineMarkdown text={suggestion.line} />}
          </div>
          <div className="sc-suggest-acts">
            {suggestion.startedAt ? (
              <Started suggestion={suggestion} campChatId={campChatId} onOpenChat={onOpenChat} />
            ) : campChatId ? (
              <StartThread campChatId={campChatId} suggestion={suggestion} />
            ) : (
              <span className="sc-suggest-state">Not started</span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

interface SuggestionCardProps {
  from: { id: string | null; title: string };
  suggestions: readonly ThreadSuggestion[];
  campChatId: string | null;
  onOpenChat?: ((conversationId: string) => void) | undefined;
}

export function SuggestionCard({ from, suggestions, campChatId, onOpenChat }: SuggestionCardProps) {
  const title = shownChatTitle(from.title);
  const fromId = from.id;
  return (
    <section className="sc-card sc-report" aria-label={`${SUGGESTED_THREADS} from ${title}`}>
      <header className="sc-card-h">
        <h3>
          {SUGGESTED_THREADS}
          {' · '}
          {fromId && onOpenChat ? (
            <button type="button" className="sc-link" onClick={() => onOpenChat(fromId)}>
              {title}
            </button>
          ) : (
            title
          )}
        </h3>
        <span className="sc-card-by">{REPORT_FOR}</span>
      </header>
      <div className="sc-report-b">
        <SuggestedThreads
          suggestions={suggestions}
          campChatId={campChatId}
          onOpenChat={onOpenChat}
        />
      </div>
      <p className="sc-card-f">{SUGGESTION_FOOTER}</p>
    </section>
  );
}
