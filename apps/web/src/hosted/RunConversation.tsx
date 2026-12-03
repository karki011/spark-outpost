import type { HostedCard, HostedEntry } from '@spark-outpost/contracts';
import { CheckIcon, ClockIcon } from '../ui/icons.tsx';
import { PublishResult } from './PublishResult.tsx';

function Steps({ entry }: { entry: Extract<HostedEntry, { kind: 'steps' }> }) {
  return (
    <li className="hr-steps">
      <ul aria-label="Tool steps">
        {entry.more > 0 && <li className="hr-step-more">{entry.more} earlier steps</li>}
        {entry.steps.map((step, index) => (
          <li key={index} className="hr-step" data-done={step.done ? '' : undefined}>
            {step.done ? <CheckIcon /> : <ClockIcon />}
            <span className="hr-step-word">{step.done ? 'Done' : 'Working'}</span>
            <span className="hr-step-name">{step.name}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}

interface RunConversationProps {
  entries: readonly HostedEntry[];
  starter: string | null;
}

type MessageEntry = Extract<HostedEntry, { kind: 'message' }>;

function speaker(entry: MessageEntry, starter: string | null): string {
  if (entry.role === 'assistant') return 'Agent';
  if (entry.askedBy === 'you') return 'You asked';
  return entry.askedBy === 'starter' && starter ? `${starter} asked` : 'Asked';
}

export function RunConversation({ entries, starter }: RunConversationProps) {
  if (entries.length === 0) return <p className="sr-quiet">Nothing here yet.</p>;
  return (
    <ol className="hr-entries" aria-label="Conversation">
      {entries.map((entry) => {
        if (entry.kind === 'steps') return <Steps key={entry.id} entry={entry} />;
        if (entry.kind === 'publish') return <PublishResult key={entry.id} entry={entry} />;
        return (
          <li key={entry.id} className="hr-message" data-role={entry.role}>
            <span className="hr-who">{speaker(entry, starter)}</span>
            <p>{entry.text}</p>
          </li>
        );
      })}
    </ol>
  );
}

interface RunCardsProps {
  cards: readonly HostedCard[];
  canAct: boolean;
  busy: boolean;
  onAnswer: (cardId: string, answer: 'allow' | 'deny') => void;
}

export function RunCards({ cards, canAct, busy, onAnswer }: RunCardsProps) {
  if (cards.length === 0) return null;
  return (
    <ul className="hr-cards" aria-label="Waiting cards">
      {cards.map((card) => (
        <li key={card.id} className="hr-card">
          <p className="hr-card-title">{card.title}</p>
          {card.detail && <code className="hr-card-detail">{card.detail}</code>}
          {card.answerable ? (
            <div className="hr-buttons">
              <button
                type="button"
                className="btn primary sm"
                disabled={busy}
                onClick={() => onAnswer(card.id, 'allow')}
              >
                Allow once
              </button>
              <button
                type="button"
                className="btn line sm"
                disabled={busy}
                onClick={() => onAnswer(card.id, 'deny')}
              >
                Deny
              </button>
            </div>
          ) : (
            <p className="sr-quiet">
              {card.reason ??
                (canAct ? null : 'Only the person who started this run or an admin can answer.')}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
