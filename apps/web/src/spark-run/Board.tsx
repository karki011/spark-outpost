import './spark-run-board.css';
import type { ReactNode } from 'react';
import {
  SPARK_RUN_STATUS_WORDS,
  type BoardCard,
  type BoardChat,
  type BoardColumn,
  type SparkRunBoardResponse,
} from '@spark-outpost/contracts';
import { countLabel } from '../ui/count-label.ts';
import { RunFacts } from './RunFacts.tsx';
import { rowTags } from './RunsList.tsx';
import { StatusWord } from './StatusWord.tsx';
import { TagChip } from './TagParts.tsx';
import { targetOfCard, targetOfChat, type Target } from './targets.ts';

interface CardShellProps {
  chat: BoardChat;
  detailFor: string;
  title: string;
  now: number;
  selected: boolean;
  badge?: ReactNode;
  showStatus?: boolean;
  onOpen: () => void;
}

function CardShell({
  chat,
  detailFor,
  title,
  now,
  selected,
  badge,
  showStatus = false,
  onOpen,
}: CardShellProps) {
  const tags = rowTags(chat.tags);
  return (
    <li>
      <button
        type="button"
        className="sr-card"
        data-detail-for={detailFor}
        data-selected={selected || undefined}
        onClick={onOpen}
      >
        <span className="sr-line">
          {showStatus && <StatusWord status={chat.status} />}
          <span className="sr-title">{title}</span>
          {badge}
        </span>
        {chat.latestRun?.waitingCard && (
          <span className="sr-waiting">Card waiting: {chat.latestRun.waitingCard.title}</span>
        )}
        {chat.latestRun && <RunFacts run={chat.latestRun} now={now} />}
        {tags.length > 0 && (
          <span className="sr-tags">
            {tags.map((tag) => (
              <TagChip key={`${tag.key}:${tag.value}`} tag={tag} />
            ))}
          </span>
        )}
      </button>
    </li>
  );
}

interface BoardProps {
  board: SparkRunBoardResponse;
  now: number;
  selectedChat: string | null;
  onDetails: (target: Target) => void;
}

function Column({
  column,
  now,
  selectedChat,
  onDetails,
}: { column: BoardColumn } & Omit<BoardProps, 'board'>) {
  const empty = column.cards.length === 0;
  const word = SPARK_RUN_STATUS_WORDS[column.status];
  return (
    <section className="sr-col" aria-label={word} data-empty={empty || undefined}>
      <header className="sr-col-head">
        <StatusWord status={column.status} />
        <span className="sr-count" aria-label={countLabel(column.cards.length, 'work item')}>
          {column.cards.length}
        </span>
      </header>
      {!empty && (
        <ul className="sr-cards" aria-label={`${word} work items`}>
          {column.cards.map((card: BoardCard) => (
            <CardShell
              key={card.workItem.id}
              chat={card.chat}
              detailFor={card.workItem.conversationId}
              title={card.workItem.title}
              now={now}
              selected={card.workItem.conversationId === selectedChat}
              badge={
                card.workItem.status === 'closed' ? <span className="sr-way">Closed</span> : null
              }
              onOpen={() => onDetails(targetOfCard(card))}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

export function Board({ board, now, selectedChat, onDetails }: BoardProps) {
  const noItem = board.noWorkItem;
  return (
    <div className="sr-board">
      {board.columns.map((column) => (
        <Column
          key={column.status}
          column={column}
          now={now}
          selectedChat={selectedChat}
          onDetails={onDetails}
        />
      ))}
      <section
        className="sr-col sr-col-loose"
        aria-label="No work item"
        data-empty={noItem.length === 0 || undefined}
      >
        <header className="sr-col-head">
          <span className="sr-col-name">No work item</span>
          <span className="sr-count" aria-label={countLabel(noItem.length, 'chat')}>
            {noItem.length}
          </span>
        </header>
        {noItem.length > 0 && (
          <>
            <p className="sr-col-note">Chats from the last {board.recentDays} days</p>
            <ul className="sr-cards" aria-label="Chats with no work item">
              {noItem.map((chat) => (
                <CardShell
                  key={chat.conversationId}
                  chat={chat}
                  detailFor={chat.conversationId}
                  title={chat.chatTitle}
                  now={now}
                  selected={chat.conversationId === selectedChat}
                  showStatus
                  onOpen={() => onDetails(targetOfChat(chat))}
                />
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
