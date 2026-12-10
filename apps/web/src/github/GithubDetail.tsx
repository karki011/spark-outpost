import type { ReactNode } from 'react';
import { ticketSourceIdSchema, type GithubInboxItem } from '@spark-outpost/contracts';
import { webLink } from '../links/web-link.ts';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { requestTicket } from '../tickets/ticket-request.ts';
import { Disclosure } from '../ui/Disclosure.tsx';
import { XIcon } from '../ui/icons.tsx';
import { dayLabel, fullDate, sizeLine, updatedLabel } from './github-model.ts';
import { ReadyBlock } from './GithubReady.tsx';
import { AuthorAvatar, ChecksMark, LabelChip } from './GithubRow.tsx';
import { People } from './People.tsx';
import { LinkedFolder } from './LinkedFolder.tsx';
import { PullDetails } from './PullDetails.tsx';
import { ReviewBlock } from './review/ReviewBlock.tsx';
import { StartChat } from './StartChat.tsx';
import { NewCommitsPill } from './StatePill.tsx';

interface GithubDetailProps {
  item: GithubInboxItem;
  now: number;
  onClose: () => void;
  onOpenChat: (conversationId: string) => void;
}

function TicketLink({ ticket }: { ticket: NonNullable<GithubInboxItem['ticket']> }) {
  const source = ticketSourceIdSchema.safeParse(ticket.source);
  const href = ticket.url ? webLink(ticket.url) : undefined;
  const text = (
    <>
      <span className="gh-chip">{ticket.key}</span>
      {ticket.status && <span className="gh-ticket-status">{ticket.status}</span>}
    </>
  );
  const title = ticket.title ?? undefined;
  if (source.success) {
    return (
      <button
        type="button"
        className="gh-ticket"
        title={title}
        aria-label={`Open ticket ${ticket.key} in Tickets`}
        onClick={() => requestTicket({ source: source.data, key: ticket.key })}
      >
        {text}
      </button>
    );
  }
  if (href) {
    return (
      <a className="gh-ticket" href={href} title={title} target="_blank" rel="noreferrer">
        {text}
      </a>
    );
  }
  return (
    <span className="gh-ticket" title={title}>
      {text}
    </span>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="gh-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function branchNote(item: GithubInboxItem): string | null {
  if (item.conflict) return 'Has a merge conflict';
  return item.behind ? 'Behind its base' : null;
}

function MoreDetails({ item }: { item: GithubInboxItem }) {
  const branch = branchNote(item);
  const summary = [branch, item.changesRequested ? 'Changes requested' : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <Disclosure
      title="More details"
      summary={summary}
      attention={item.conflict || item.changesRequested}
      className="gh-more-fold"
    >
      {item.labels.length > 0 && (
        <div className="gh-detail-pills">
          {item.labels.map((label) => (
            <LabelChip key={label.name} label={label} />
          ))}
        </div>
      )}
      <dl className="gh-pr-facts">
        {branch && <Fact label="Branch">{branch}</Fact>}
        {item.changesRequested && <Fact label="Review">Changes requested</Fact>}
        {item.openThreads !== null && item.openThreads > 0 && (
          <Fact label="Threads">{item.openThreads} open</Fact>
        )}
        {item.comments !== null && item.comments > 0 && (
          <Fact label="Comments">{item.comments}</Fact>
        )}
        <Fact label="Assignees">
          <People item={item} logins={item.assignees} role="Assigned to" empty="No one" />
        </Fact>
        <Fact label="Waiting on">
          <People item={item} logins={item.waitingOn} role="Waiting on" empty="No one" />
        </Fact>
        <Fact label="Approved by">
          <People item={item} logins={item.approvedBy} role="Approved by" empty="No one" />
        </Fact>
      </dl>
    </Disclosure>
  );
}

function Actions({ item, onOpenChat }: Pick<GithubDetailProps, 'item' | 'onOpenChat'>) {
  const href = webLink(item.url);
  const conversationId = item.conversationId;
  return (
    <div className="gh-detail-actions">
      <StartChat key={`${item.id}:start`} item={item} onOpenChat={onOpenChat} />
      {conversationId && (
        <button type="button" className="btn primary sm" onClick={() => onOpenChat(conversationId)}>
          <Glyph name="chat" size={13} />
          Open chat
        </button>
      )}
      {href && (
        <a
          className={conversationId ? 'btn line sm' : 'btn primary sm'}
          href={href}
          target="_blank"
          rel="noreferrer"
        >
          <Glyph name="pr" size={13} />
          Open on GitHub
        </a>
      )}
    </div>
  );
}

export function GithubDetail({ item, now, onClose, onOpenChat }: GithubDetailProps) {
  const size = sizeLine(item);
  return (
    <aside className="gh-detail" aria-labelledby="gh-detail-title">
      <header className="gh-detail-head">
        <h3 id="gh-detail-title">{item.title}</h3>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close details"
          title="Close details · Esc"
          onClick={onClose}
        >
          <XIcon />
        </button>
      </header>
      <p className="gh-detail-sub">
        <AuthorAvatar item={item} /> {item.repo} #{item.number} ·{' '}
        <time dateTime={item.createdAt} title={fullDate(item.createdAt)}>
          opened {dayLabel(item.createdAt, now)}
        </time>{' '}
        ·{' '}
        <time dateTime={item.updatedAt} title={fullDate(item.updatedAt)}>
          {updatedLabel(item.updatedAt, now)}
        </time>
        {item.updatedSinceSeen && (
          <>
            {' '}
            <NewCommitsPill />
          </>
        )}
      </p>
      {item.headRef && (
        <p className="gh-branches">
          <code>{item.headRef}</code>
          <span aria-label="into"> → </span>
          <code>{item.baseRef || 'base'}</code>
        </p>
      )}
      <ReviewBlock key={`${item.id}:review`} item={item} onOpenChat={onOpenChat} />
      <LinkedFolder key={`${item.id}:folder`} item={item} />
      <Actions item={item} onOpenChat={onOpenChat} />
      <ReadyBlock item={item} now={now} />
      <dl className="gh-facts">
        <Fact label="Checks">
          <ChecksMark item={item} />
        </Fact>
        {size && <Fact label="Size">{size}</Fact>}
        <Fact label="Waiting on">
          <People item={item} logins={item.waitingOn} role="Waiting on" empty="No one" />
        </Fact>
        {item.ticket && (
          <Fact label="Ticket">
            <TicketLink ticket={item.ticket} />
          </Fact>
        )}
      </dl>
      <PullDetails key={`${item.id}:details`} item={item} />
      <MoreDetails key={`${item.id}:more`} item={item} />
    </aside>
  );
}
