import type { GithubInboxItem, GithubInboxLabel } from '@spark-outpost/contracts';
import type { ReactNode } from 'react';
import { Glyph, type GlyphName } from '../tickets/ticket-icons.tsx';
import { ChevronIcon } from '../ui/icons.tsx';
import { ageLabel, botsState, checksLine, fullDate, isFresh, labelColor } from './github-model.ts';
import type { HiddenMatch } from './github-search.ts';
import { Highlight } from './Highlight.tsx';
import { checksTone, rowStatus, type ChecksTone } from './row-status.ts';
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

const CHECK_GLYPH: Record<ChecksTone, GlyphName> = {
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

export function ChecksMark({
  item,
  spelled = false,
}: {
  item: GithubInboxItem;
  spelled?: boolean;
}) {
  const tone = checksTone(item);
  const text = checksLine(item);
  if (spelled) {
    return (
      <span className={`gh-checks ${tone ?? 'none'}`}>
        {tone && <Glyph name={CHECK_GLYPH[tone]} size={12} />}
        {text}
      </span>
    );
  }
  if (!tone) return null;
  return (
    <span className={`gh-checks ${tone}`} title={text}>
      <Glyph name={CHECK_GLYPH[tone]} size={12} />
      <span className="sr-only">{text}, </span>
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
  const status = rowStatus(item);
  const classes = ['gh-row', nested ? 'nested' : null, item.unseen ? 'unseen' : null];
  return (
    <li className={classes.filter(Boolean).join(' ')} data-selected={selected || undefined}>
      <button
        type="button"
        className="gh-main"
        data-id={item.id}
        aria-current={selected ? 'true' : undefined}
        title={item.title}
        onClick={() => onOpen(item)}
      >
        <i className="gh-dot" aria-hidden="true" data-on={isFresh(item) || undefined} />
        <span className="gh-text">
          <span className="gh-title">
            <Highlight text={item.title} terms={terms} />
            {item.unseen && <span className="sr-only">, new</span>}
          </span>
          <span className="gh-meta">
            <ChecksMark item={item} />
            <span className="gh-where">
              <Highlight
                text={showRepo ? `${item.repo} #${item.number}` : `#${item.number}`}
                terms={terms}
              />
            </span>
            <span aria-hidden="true">·</span>
            <span className="gh-author">
              <Highlight text={item.author} terms={terms} />
            </span>
            <span aria-hidden="true">·</span>
            <time
              className="gh-age"
              dateTime={item.updatedAt}
              title={`Updated ${fullDate(item.updatedAt)}`}
            >
              {ageLabel(item.updatedAt, now)}
            </time>
            {terms.length > 0 && <SearchHits item={item} terms={terms} />}
            {hidden && <HiddenLine hidden={hidden} terms={terms} />}
          </span>
        </span>
        {status && (
          <span className={`gh-status ${status.tone}`}>
            <Glyph name={status.glyph} size={12} />
            {status.word}
          </span>
        )}
      </button>
    </li>
  );
}

interface FoldRowProps {
  items: readonly GithubInboxItem[];
  label: ReactNode;
  meta?: ReactNode;
  kind: 'bots' | 'repo';
  expanded: boolean;
  onToggle: () => void;
}

function FoldRow({ items, label, meta, kind, expanded, onToggle }: FoldRowProps) {
  const state = botsState(items);
  const fresh = items.filter(isFresh).length;
  return (
    <li className={`gh-row fold ${kind}`}>
      <button type="button" className="gh-main" aria-expanded={expanded} onClick={onToggle}>
        <i className="gh-dot" aria-hidden="true" data-on={fresh > 0 || undefined} />
        <span className="gh-text">
          <span className="gh-title">
            <ChevronIcon />
            {label} <span className="gh-n">{items.length}</span>
            <span className="sr-only"> pull requests</span>
            {fresh > 0 && (
              <span className="gh-fresh">
                <span className="sr-only">, </span>
                {fresh} new
              </span>
            )}
          </span>
          {meta && <span className="gh-meta">{meta}</span>}
        </span>
        {state === 'failing' && (
          <span className="gh-status bad">
            <Glyph name="x-circle" size={12} />
            Failing
          </span>
        )}
        {state === 'conflict' && (
          <span className="gh-status warn">
            <Glyph name="warn" size={12} />
            Conflict
          </span>
        )}
      </button>
    </li>
  );
}

interface RepoRowProps {
  repo: string;
  items: readonly GithubInboxItem[];
  expanded: boolean;
  onToggle: () => void;
}

export function RepoRow({ repo, items, expanded, onToggle }: RepoRowProps) {
  const slash = repo.indexOf('/');
  const label = (
    <span className="gh-repo">
      <span className="gh-owner">{repo.slice(0, slash + 1)}</span>
      {repo.slice(slash + 1)}
    </span>
  );
  return (
    <FoldRow items={items} label={label} kind="repo" expanded={expanded} onToggle={onToggle} />
  );
}

interface BotsRowProps {
  items: GithubInboxItem[];
  expanded: boolean;
  now: number;
  onToggle: () => void;
}

export function BotsRow({ items, expanded, now, onToggle }: BotsRowProps) {
  const newest = items.reduce(
    (last, item) => (item.updatedAt > last ? item.updatedAt : last),
    items[0]!.updatedAt,
  );
  const repos = new Set(items.map((item) => item.repo)).size;
  const meta = (
    <>
      <span>{repos === 1 ? '1 repository' : `${repos} repositories`}</span>
      <span aria-hidden="true">·</span>
      <time className="gh-age" dateTime={newest}>
        {ageLabel(newest, now)}
      </time>
    </>
  );
  return (
    <FoldRow
      items={items}
      label="Dependency updates"
      meta={meta}
      kind="bots"
      expanded={expanded}
      onToggle={onToggle}
    />
  );
}
