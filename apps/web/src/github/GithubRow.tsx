import type { GithubInboxItem, GithubInboxLabel } from '@spark-outpost/contracts';
import { UserAvatar } from '../brand/UserAvatar.tsx';
import { Glyph, type GlyphName } from '../tickets/ticket-icons.tsx';
import {
  ageLabel,
  authorAvatarSrc,
  checksLine,
  fullDate,
  isFresh,
  labelColor,
} from './github-model.ts';
import type { HiddenMatch } from './github-search.ts';
import { Highlight } from './Highlight.tsx';
import { CHECKS_WORD, checksTone, rowStatus, type ChecksTone } from './row-status.ts';
import { TicketChip } from './StatePill.tsx';

interface GithubRowProps {
  item: GithubInboxItem;
  selected: boolean;
  nested?: boolean;
  showRepo?: boolean;
  now: number;
  terms?: readonly string[];
  hidden?: HiddenMatch | null;
  onOpen: (item: GithubInboxItem) => void;
}

export const CHECK_GLYPH: Record<ChecksTone, GlyphName> = {
  bad: 'x-circle',
  busy: 'clock',
  good: 'check',
};

export function LabelChip({
  label,
  terms = [],
}: {
  label: GithubInboxLabel;
  terms?: readonly string[];
}) {
  return (
    <span className="gh-label">
      <i aria-hidden="true" style={{ background: labelColor(label.color) }} />
      <span className="gh-label-name">
        <Highlight text={label.name} terms={terms} />
      </span>
    </span>
  );
}

function HiddenLine({ hidden, terms }: { hidden: HiddenMatch; terms: readonly string[] }) {
  return (
    <span className="gh-found">
      {hidden.where === 'branch' ? 'Branch ' : 'In description: '}
      <Highlight text={hidden.text} terms={terms} />
    </span>
  );
}

export function ChecksMark({ item }: { item: GithubInboxItem }) {
  const tone = checksTone(item);
  return (
    <span className={`gh-checks ${tone ?? 'none'}`}>
      {tone && <Glyph name={CHECK_GLYPH[tone]} size={12} />}
      {checksLine(item)}
    </span>
  );
}

export function ChecksCell({ item }: { item: GithubInboxItem }) {
  const tone = checksTone(item);
  if (!tone) {
    return (
      <span className="gh-col-checks gh-blank">
        <span aria-hidden="true">—</span>
        <span className="sr-only">No checks</span>
      </span>
    );
  }
  return (
    <span className={`gh-col-checks gh-checks ${tone}`} title={checksLine(item)}>
      <Glyph name={CHECK_GLYPH[tone]} size={14} />
      <span className="gh-word">{CHECKS_WORD[tone]}</span>
    </span>
  );
}

function StatusCell({ item }: { item: GithubInboxItem }) {
  const status = rowStatus(item);
  if (!status) {
    return (
      <span className="gh-col-status gh-blank" aria-hidden="true">
        —
      </span>
    );
  }
  return (
    <span className={`gh-col-status gh-status ${status.tone}`}>
      <Glyph name={status.glyph} size={14} />
      {status.word}
    </span>
  );
}

function SearchHits({ item, terms }: { item: GithubInboxItem; terms: readonly string[] }) {
  const lower = terms.map((term) => term.toLowerCase());
  const hit = (text: string) => lower.some((term) => text.toLowerCase().includes(term));
  return (
    <>
      {item.ticket && hit(item.ticket.key) && (
        <TicketChip ticketKey={item.ticket.key} terms={terms} />
      )}
      {item.labels
        .filter((label) => hit(label.name))
        .map((label) => (
          <LabelChip key={label.name} label={label} terms={terms} />
        ))}
    </>
  );
}

export function GithubRow({
  item,
  selected,
  nested = false,
  showRepo = true,
  now,
  terms = [],
  hidden = null,
  onOpen,
}: GithubRowProps) {
  const classes = ['gh-row', nested ? 'nested' : null, item.unseen ? 'unseen' : null];
  return (
    <li className={classes.filter(Boolean).join(' ')} data-selected={selected || undefined}>
      <button
        type="button"
        className="gh-main gh-cols"
        data-id={item.id}
        aria-current={selected ? 'true' : undefined}
        title={item.title}
        onClick={() => onOpen(item)}
      >
        <span className="gh-name">
          <i className="gh-dot" aria-hidden="true" data-on={isFresh(item) || undefined} />
          <span className="gh-num">
            <Highlight text={`#${item.number}`} terms={terms} />
          </span>
          <span className="gh-title">
            <Highlight text={item.title} terms={terms} />
            {item.unseen && <span className="sr-only">, new</span>}
          </span>
          {showRepo && (
            <span className="gh-repo-name">
              <Highlight text={item.repo} terms={terms} />
            </span>
          )}
          {item.folder?.missing && (
            <span className="gh-folder-tag">
              <Glyph name="warn" size={12} />
              Folder missing
            </span>
          )}
        </span>
        {terms.length > 0 && (
          <span className="gh-hits">
            <SearchHits item={item} terms={terms} />
            {hidden && <HiddenLine hidden={hidden} terms={terms} />}
          </span>
        )}
        <ChecksCell item={item} />
        <StatusCell item={item} />
        <span className="gh-who" title={item.author}>
          <UserAvatar displayName={item.author} size={20} src={authorAvatarSrc(item)} />
          <span className="gh-author">
            <Highlight text={item.mine ? 'You' : item.author} terms={terms} />
          </span>
        </span>
        <time
          className="gh-age"
          dateTime={item.updatedAt}
          title={`Updated ${fullDate(item.updatedAt)}`}
        >
          {ageLabel(item.updatedAt, now)}
        </time>
      </button>
    </li>
  );
}

export function ColumnHead() {
  return (
    <div className="gh-colhead gh-cols" aria-hidden="true">
      <span className="gh-name">Name</span>
      <span className="gh-col-checks">Checks</span>
      <span className="gh-col-status">Status</span>
      <span className="gh-who">Author</span>
      <span className="gh-age">Updated</span>
    </div>
  );
}
