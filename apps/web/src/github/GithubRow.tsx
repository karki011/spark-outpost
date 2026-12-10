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

export function ChecksMeta({ item }: { item: GithubInboxItem }) {
  const tone = checksTone(item);
  if (!tone) return null;
  const word =
    tone === 'bad' && item.failingChecks > 0 ? `${item.failingChecks} failing` : CHECKS_WORD[tone];
  return (
    <span className={`gh-meta-item gh-checks ${tone}`} title={checksLine(item)}>
      <Glyph name={CHECK_GLYPH[tone]} size={14} />
      {word}
      <span className="sr-only"> checks</span>
    </span>
  );
}

function StatusMeta({ item }: { item: GithubInboxItem }) {
  const status = rowStatus(item);
  if (!status) return null;
  return (
    <span className={`gh-meta-item gh-status ${status.tone}`}>
      <Glyph name={status.glyph} size={14} />
      {status.word}
    </span>
  );
}

export function PullState({ item }: { item: GithubInboxItem }) {
  return (
    <span className={`gh-pr-state${item.draft ? ' draft' : ''}`} aria-hidden="true">
      <Glyph name={item.draft ? 'pr-draft' : 'pr'} size={16} />
    </span>
  );
}

export function PullTitle({
  item,
  terms = [],
}: {
  item: GithubInboxItem;
  terms?: readonly string[];
}) {
  return (
    <span className="gh-title">
      <Highlight text={item.title} terms={terms} />
      {item.unseen && <span className="sr-only">, new</span>}
    </span>
  );
}

export function PullNumber({
  item,
  terms = [],
}: {
  item: GithubInboxItem;
  terms?: readonly string[];
}) {
  return (
    <span className="gh-meta-item gh-num">
      <Highlight text={`#${item.number}`} terms={terms} />
    </span>
  );
}

function Author({ item }: { item: GithubInboxItem }) {
  const name = item.mine ? 'You' : item.author;
  return (
    <span className="gh-pr-avatar" role="img" aria-label={`by ${name}`} title={name}>
      <UserAvatar displayName={item.author} size={20} src={authorAvatarSrc(item)} />
    </span>
  );
}

function Comments({ count }: { count: number | null }) {
  if (!count) return null;
  return (
    <span className="gh-pr-comments" title={count === 1 ? '1 comment' : `${count} comments`}>
      <Glyph name="chat" size={14} />
      {count}
      <span className="sr-only">{count === 1 ? ' comment' : ' comments'}</span>
    </span>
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
        className="gh-main gh-pr"
        data-id={item.id}
        aria-current={selected ? 'true' : undefined}
        title={item.title}
        onClick={() => onOpen(item)}
      >
        <i className="gh-dot" aria-hidden="true" data-on={isFresh(item) || undefined} />
        <PullState item={item} />
        <span className="gh-pr-body">
          <span className="gh-pr-line">
            <PullTitle item={item} terms={terms} />
            {item.ticket && <TicketChip ticketKey={item.ticket.key} terms={terms} />}
            {item.labels.map((label) => (
              <LabelChip key={label.name} label={label} terms={terms} />
            ))}
          </span>
          <span className="gh-meta">
            <PullNumber item={item} terms={terms} />
            {showRepo && (
              <span className="gh-meta-item gh-repo-name">
                <Highlight text={item.repo} terms={terms} />
              </span>
            )}
            <span className="gh-meta-item">
              updated{' '}
              <time
                className="gh-age"
                dateTime={item.updatedAt}
                title={`Updated ${fullDate(item.updatedAt)}`}
              >
                {ageLabel(item.updatedAt, now)}
              </time>
            </span>
            <ChecksMeta item={item} />
            <StatusMeta item={item} />
          </span>
          {hidden && <HiddenLine hidden={hidden} terms={terms} />}
        </span>
        <span className="gh-pr-side">
          <Comments count={item.comments} />
          <Author item={item} />
        </span>
      </button>
    </li>
  );
}
