import '../../ui/loading/loading.css';
import { memo, type CSSProperties } from 'react';
import type { ChangeEntry, ChangeRepo } from '@spark-outpost/contracts';
import { changeTag, splitPath } from '../../chat/changes/FileChangeList.tsx';
import { filesLabel, formatCount } from '../../chat/changes/change-rules.ts';
import { BranchIcon, ChevronIcon, CommentIcon } from '../../ui/icons.tsx';
import { notesLabel } from '../notes/notes-model.ts';
import { useTooltip } from '../../ui/Tooltip.tsx';
import type { FileRow } from '../file-rows.ts';

const STATUS = {
  added: { letter: 'A', label: 'new' },
  modified: { letter: 'M', label: 'modified' },
  deleted: { letter: 'D', label: 'deleted' },
  renamed: { letter: 'R', label: 'renamed' },
  untracked: { letter: 'U', label: 'untracked' },
} as const;

const UNTRACKED_NOTE = 'New file git isn’t tracking yet';
const REPO_NOTE = 'Uncommitted changes on this branch';

const SKELETON_WIDTHS = ['58%', '72%', '46%', '64%', '52%', '68%'];

function place(top: number): CSSProperties {
  return { transform: `translateY(${top}px)` };
}

function status(entry: ChangeEntry) {
  if (entry.untracked) return STATUS.untracked;
  return STATUS[entry.oldPath ? 'renamed' : entry.change];
}

function rowLabel(
  entry: ChangeEntry,
  run: string | null,
  repo: string | null,
  notes: number,
): string {
  const parts = [entry.path, entry.untracked ? UNTRACKED_NOTE : (changeTag(entry) ?? 'modified')];
  if (entry.added === null || entry.removed === null) parts.push('binary');
  else {
    parts.push(`${entry.added.toLocaleString('en-US')} added`);
    parts.push(`${entry.removed.toLocaleString('en-US')} removed`);
  }
  if (run) parts.push(run);
  if (repo) parts.push(`in ${repo}`);
  if (notes > 0) parts.push(notesLabel(notes));
  return parts.join(', ');
}

interface Placed {
  index: number;
  top: number;
  active: boolean;
  position: number;
  setSize: number;
  onActivate(index: number): void;
}

interface RepoRowViewProps extends Placed {
  repo: ChangeRepo | null;
  fallback: string;
  count: number;
  collapsed: boolean;
}

export const RepoRowView = memo(function RepoRowView(props: RepoRowViewProps) {
  const { index, top, active, position, setSize, onActivate, repo, fallback, count } = props;
  const tip = useTooltip(REPO_NOTE);
  const name = repo?.name ?? fallback;
  const where = [repo?.branch, filesLabel(count)].filter(Boolean).join(' · ');
  return (
    <>
      <div
        id={`dd-row-${index}`}
        className={active ? 'dd-row dd-repo active' : 'dd-row dd-repo'}
        role="treeitem"
        aria-level={1}
        aria-posinset={position}
        aria-setsize={setSize}
        aria-expanded={!props.collapsed}
        aria-selected={false}
        aria-label={`${name}, ${where}. ${REPO_NOTE}`}
        style={place(top)}
        {...tip.triggerProps}
        onClick={() => onActivate(index)}
      >
        <span className="dd-repo-line">
          <span className={props.collapsed ? 'dd-chev' : 'dd-chev open'} aria-hidden="true">
            <ChevronIcon />
          </span>
          <b className="dd-repo-name">{name}</b>
          {repo && (
            <span className="dd-n">
              <span className="plus">+{formatCount(repo.added)}</span>
              <span className="minus">−{formatCount(repo.removed)}</span>
            </span>
          )}
        </span>
        <span className="dd-repo-meta">
          <BranchIcon />
          {repo?.branch && <span className="dd-repo-where">{repo.branch}</span>}
          <span className="dd-repo-files">{filesLabel(count)}</span>
        </span>
      </div>
      {tip.tooltip}
    </>
  );
});

interface FolderRowViewProps extends Placed {
  level: 1 | 2;
  path: string;
  count: number;
  collapsed: boolean;
}

export const FolderRowView = memo(function FolderRowView(props: FolderRowViewProps) {
  const { index, top, active, position, setSize, onActivate, level, path, count, collapsed } =
    props;
  const classes = ['dd-row', 'dd-folder', level === 2 ? 'nested' : '', active ? 'active' : ''];
  return (
    <div
      id={`dd-row-${index}`}
      className={classes.filter(Boolean).join(' ')}
      role="treeitem"
      aria-level={level}
      aria-posinset={position}
      aria-setsize={setSize}
      aria-expanded={!collapsed}
      aria-selected={false}
      style={place(top)}
      onClick={() => onActivate(index)}
    >
      <span className={collapsed ? 'dd-chev' : 'dd-chev open'} aria-hidden="true">
        <ChevronIcon />
      </span>
      <span className="dd-folder-name">{path || 'Top folder'}</span>
      <span className="dd-folder-count">{count.toLocaleString('en-US')}</span>
    </div>
  );
});

interface FileRowViewProps extends Placed {
  level: 1 | 2 | 3;
  entry: ChangeEntry;
  selected: boolean;
  run: string | null;
  repo: string | null;
  inFolder: boolean;
  notes: number;
}

const NESTING = { 1: '', 2: 'nested', 3: 'nested deep' } as const;

export const FileRowView = memo(function FileRowView(props: FileRowViewProps) {
  const { index, top, active, position, setSize, onActivate, level, entry, selected, run } = props;
  const [dir, name] = splitPath(entry.path);
  const mark = status(entry);
  const classes = ['dd-row', 'dd-file', NESTING[level], active ? 'active' : ''];
  return (
    <div
      id={`dd-row-${index}`}
      className={classes.filter(Boolean).join(' ')}
      role="treeitem"
      aria-level={level}
      aria-posinset={position}
      aria-setsize={setSize}
      aria-selected={selected}
      aria-label={rowLabel(entry, run, props.repo, props.notes)}
      title={entry.oldPath ? `${entry.oldPath} → ${entry.path}` : entry.path}
      style={place(top)}
      onClick={() => onActivate(index)}
    >
      <span className={`dd-status ${mark.label}`} aria-hidden="true">
        {mark.letter}
      </span>
      <span className="dd-file-name">
        {!props.inFolder && dir && <span className="dd-dir">{dir}</span>}
        {name}
      </span>
      {entry.untracked && (
        <span className="dd-untracked" aria-hidden="true" title={UNTRACKED_NOTE}>
          untracked
        </span>
      )}
      {props.notes > 0 && (
        <span className="dd-file-notes" aria-hidden="true" title={notesLabel(props.notes)}>
          <CommentIcon />
          {props.notes}
        </span>
      )}
      {run && <span className="dd-run">{run}</span>}
      {entry.added !== null && entry.removed !== null ? (
        <span className="dd-n">
          <span className="plus">+{formatCount(entry.added)}</span>
          <span className="minus">−{formatCount(entry.removed)}</span>
        </span>
      ) : (
        <span className="dd-n">binary</span>
      )}
    </div>
  );
});

interface SkeletonRowProps {
  id: string;
  row: FileRow | null;
  top: number;
}

export function SkeletonRow({ id, row, top }: SkeletonRowProps) {
  const width = SKELETON_WIDTHS[Math.round(top / 30) % SKELETON_WIDTHS.length];
  return (
    <div
      id={id}
      className={`dd-row dd-file ${row ? NESTING[row.level] : ''}`}
      role="treeitem"
      aria-level={row?.level ?? 1}
      aria-selected={false}
      aria-busy="true"
      aria-label="Loading file"
      style={place(top)}
    >
      <span className="skel-bar skel-icon" />
      <span className="skel-bar" style={{ width }} />
    </div>
  );
}
