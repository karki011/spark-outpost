import type { GithubInboxItem, GithubInboxLabel } from '@spark-outpost/contracts';
import { Glyph, type GlyphName } from '../tickets/ticket-icons.tsx';
import { checksLine, isFresh, labelColor } from './github-model.ts';
import type { HiddenMatch } from './github-search.ts';
import { Highlight } from './Highlight.tsx';
import { RowFolder } from './LinkedFolder.tsx';
import { PersonAvatar } from './People.tsx';
import { RowExtras, RowFacts, RowSignals } from './RowMeta.tsx';
import { checksTone, type ChecksTone } from './row-status.ts';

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

export function AuthorAvatar({ item }: { item: GithubInboxItem }) {
  const name = item.mine ? 'You' : item.author;
  return <PersonAvatar item={item} login={item.author} label={`Opened by ${name}`} />;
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

function matchingLabels(item: GithubInboxItem, terms: readonly string[]): GithubInboxLabel[] {
  const lower = terms.map((term) => term.toLowerCase());
  return item.labels.filter((label) =>
    lower.some((term) => label.name.toLowerCase().includes(term)),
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
            {matchingLabels(item, terms).map((label) => (
              <LabelChip key={label.name} label={label} terms={terms} />
            ))}
          </span>
          <span className="gh-meta">
            <RowFacts item={item} showRepo={showRepo} now={now} terms={terms} />
            <RowSignals item={item} />
            <RowExtras item={item} terms={terms} />
          </span>
          {hidden && <HiddenLine hidden={hidden} terms={terms} />}
        </span>
        <span className="gh-pr-side">
          <Comments count={item.comments} />
          <AuthorAvatar item={item} />
        </span>
      </button>
      <RowFolder item={item} />
    </li>
  );
}
