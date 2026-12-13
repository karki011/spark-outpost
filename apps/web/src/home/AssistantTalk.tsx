import { useQuery } from '@tanstack/react-query';
import type { AssistantHistory } from '@spark-outpost/contracts';
import { assistantApi, assistantKeys } from '../api/assistant.ts';
import { api, queryKeys } from '../api/client.ts';
import { Markdown } from '../chat/markdown/Markdown.tsx';
import { askRows, lastExchange, type PendingAsk } from '../island/ask-history-model.ts';
import { StatusMark } from '../ui/status-marks.tsx';
import { useMinuteClock } from '../ui/use-minute-clock.ts';

interface AssistantTalkProps {
  speaker: string;
  pages: readonly AssistantHistory[] | undefined;
  asks: readonly PendingAsk[];
  onOpenConversation: (conversationId: string) => void;
}

function useAssistantChat() {
  const view = useQuery({ queryKey: assistantKeys.settings, queryFn: assistantApi.settings });
  const id = view.data?.conversationId ?? null;
  const detail = useQuery({
    queryKey: queryKeys.conversation(id ?? 'none'),
    queryFn: () => api.getConversation(id!),
    enabled: id !== null,
  });
  const waiting = (detail.data?.approvals ?? []).filter(
    (approval) => approval.payload.sparkAction !== undefined && approval.status === 'pending',
  ).length;
  return { id, waiting };
}

export function AssistantTalk({ speaker, pages, asks, onOpenConversation }: AssistantTalkProps) {
  const now = useMinuteClock();
  const chat = useAssistantChat();
  const latest = lastExchange(askRows(pages ?? [], [], asks, now));
  if (!latest && !chat.id) return null;
  return (
    <section className="htalk" aria-label={`Conversation with ${speaker}`}>
      {latest && (
        <div className="htalk-x" aria-live="polite">
          <p className="htalk-q">
            <span className="sr-only">You asked: </span>
            {latest.question}
          </p>
          <div className="htalk-a">
            <b>{speaker}</b>
            {latest.answer !== null && <Markdown text={latest.answer} />}
            {latest.answer === null && latest.status !== 'failed' && (
              <p className="htalk-note">Thinking…</p>
            )}
            {latest.status === 'failed' && (
              <p className="htalk-note">{speaker} couldn’t answer this one.</p>
            )}
          </div>
        </div>
      )}
      <div className="htalk-foot">
        {chat.waiting > 0 && (
          <span className="htalk-wait">
            <StatusMark kind="needs" />
            {chat.waiting === 1 ? '1 card waits' : `${chat.waiting} cards wait`} for your answer
          </span>
        )}
        {chat.id && (
          <button
            type="button"
            className="btn ghost xs"
            onClick={() => onOpenConversation(chat.id!)}
          >
            Open conversation
          </button>
        )}
      </div>
    </section>
  );
}
