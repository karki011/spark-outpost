import type { KeyboardEvent } from 'react';
import type { SparkRun, SparkRunTag } from '@spark-outpost/contracts';
import { BellIcon } from '../ui/icons.tsx';
import { RunFacts } from './RunFacts.tsx';
import { StatusWord } from './StatusWord.tsx';
import { TagChip } from './TagParts.tsx';
import type { Target } from './targets.ts';
import { targetOfRun } from './targets.ts';

const SHOWN_DERIVED = new Set(['source']);
const STEPS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

export function rowTags(tags: readonly SparkRunTag[]): SparkRunTag[] {
  return tags.filter((tag) => !tag.derived || SHOWN_DERIVED.has(tag.key));
}

function moveBetweenRows(event: KeyboardEvent<HTMLUListElement>): void {
  const target = event.target;
  if (!(target instanceof HTMLButtonElement) || !target.matches('.sr-main')) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.sr-main')];
  const at = rows.indexOf(target);
  const next =
    event.key === 'Home'
      ? rows[0]
      : event.key === 'End'
        ? rows.at(-1)
        : STEPS[event.key]
          ? rows[at + STEPS[event.key]!]
          : undefined;
  if (!next) return;
  event.preventDefault();
  next.focus();
}

interface RunRowProps {
  run: SparkRun;
  now: number;
  selected: boolean;
  onOpenChat?: ((conversationId: string) => void) | undefined;
  onDetails: (target: Target) => void;
}

function RunRow({ run, now, selected, onOpenChat, onDetails }: RunRowProps) {
  const tags = rowTags(run.tags);
  return (
    <li className="sr-row" data-selected={selected || undefined}>
      <button
        type="button"
        className="sr-main"
        data-id={run.id}
        title={onOpenChat ? 'Open chat' : 'Details'}
        onClick={() => (onOpenChat ? onOpenChat(run.conversationId) : onDetails(targetOfRun(run)))}
      >
        <span className="sr-line">
          <StatusWord status={run.status} />
          <span className="sr-title">{run.chatTitle}</span>
          <span className="sr-way" data-way={run.way}>
            {run.way === 'tracked' ? 'Tracked work' : 'Plain run'}
          </span>
          {run.chatArchived && <span className="sr-way">Archived</span>}
        </span>
        {run.waitingCard && (
          <span className="sr-waiting">
            <BellIcon />
            <span>Card waiting: {run.waitingCard.title}</span>
          </span>
        )}
        <RunFacts run={run} now={now} />
        {tags.length > 0 && (
          <span className="sr-tags">
            {tags.map((tag) => (
              <TagChip key={`${tag.key}:${tag.value}`} tag={tag} />
            ))}
          </span>
        )}
      </button>
      <button
        type="button"
        className="btn line sm sr-details"
        data-detail-for={run.conversationId}
        aria-label={`Details for ${run.chatTitle}`}
        onClick={() => onDetails(targetOfRun(run))}
      >
        Details
      </button>
    </li>
  );
}

interface RunsListProps {
  runs: readonly SparkRun[];
  now: number;
  selectedChat: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onOpenChat?: ((conversationId: string) => void) | undefined;
  onDetails: (target: Target) => void;
}

export function RunsList({
  runs,
  now,
  selectedChat,
  hasMore,
  loadingMore,
  onLoadMore,
  onOpenChat,
  onDetails,
}: RunsListProps) {
  return (
    <>
      <ul className="sr-rows" aria-label="Runs, newest first" onKeyDown={moveBetweenRows}>
        {runs.map((run) => (
          <RunRow
            key={run.id}
            run={run}
            now={now}
            selected={run.conversationId === selectedChat}
            onOpenChat={onOpenChat}
            onDetails={onDetails}
          />
        ))}
      </ul>
      {hasMore && (
        <div className="sr-more">
          <button
            type="button"
            className="btn line sm"
            disabled={loadingMore}
            aria-busy={loadingMore}
            onClick={onLoadMore}
          >
            Load more
          </button>
        </div>
      )}
    </>
  );
}
