import './ticket-hierarchy.css';
import { useState, type ReactNode } from 'react';
import type { TicketDetail, TicketParentRef, TicketSubtask } from '@spark-outpost/contracts';
import { ChevronIcon } from '../ui/icons.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { StatusBadge } from './StatusChip.tsx';
import { doneCount, treeLevels, type TreeLevel } from './ticket-tree.ts';

interface CrumbsProps {
  chain: TicketDetail[];
  nearest: TicketParentRef | null;
  onOpen: (key: string) => void;
}

export function TicketCrumbs({ chain, nearest, onOpen }: CrumbsProps) {
  const crumbs: { key: string; title: string; type?: string | null }[] =
    chain.length > 0 ? chain : nearest ? [nearest] : [];
  if (crumbs.length === 0) return null;
  return (
    <nav className="tk-crumbs" aria-label="Parents">
      <ol>
        {crumbs.map((crumb) => (
          <li key={crumb.key}>
            <button
              type="button"
              className="tk-crumb"
              title={`${crumb.key} ${crumb.title}`}
              aria-label={[crumb.type, crumb.key, crumb.title].filter(Boolean).join(' ')}
              onClick={() => onOpen(crumb.key)}
            >
              {crumb.type && <span className="tk-crumb-type">{crumb.type}</span>}
              <span className="tk-key">{crumb.key}</span>
              <span className="tk-crumb-title">{crumb.title}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

interface HierarchyProps {
  chain: TicketDetail[];
  current: TicketDetail;
  loading: boolean;
  failed: boolean;
  sourceName: string;
  onOpen: (key: string) => void;
}

export function TicketHierarchy(props: HierarchyProps) {
  const { chain, current, loading, failed, sourceName, onOpen } = props;
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const levels = treeLevels(chain, current);
  if (!current.parent && current.subtasks.length === 0) return null;

  const flip = (set: ReadonlySet<string>, key: string) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  };

  const leaf = (item: TicketSubtask) => (
    <li key={item.key}>
      <TreeRow item={item} count={null} onOpen={onOpen} />
    </li>
  );

  const childrenOf = (level: TreeLevel, index: number): ReactNode[] => {
    const below = levels[index + 1];
    if (!below) return level.children.map(leaf);
    const hidden = level.children.length - 1;
    const open = expanded.has(level.item.key);
    const rows = open
      ? level.children.map((child) =>
          child.key === level.pathChild ? branch(index + 1) : leaf(child),
        )
      : [branch(index + 1)];
    if (hidden <= 0) return rows;
    return [
      ...rows,
      <li key="more">
        <button
          type="button"
          className="tk-tree-more"
          aria-expanded={open}
          onClick={() => setExpanded(flip(expanded, level.item.key))}
        >
          <ChevronIcon />
          {open ? `Show fewer under ${level.item.key}` : `${hidden} more under ${level.item.key}`}
        </button>
      </li>,
    ];
  };

  const branch = (index: number): ReactNode => {
    const level = levels[index]!;
    const isCurrent = index === levels.length - 1;
    const hasChildren = level.children.length > 0;
    const open = hasChildren && !closed.has(level.item.key);
    return (
      <li key={level.item.key}>
        <TreeRow
          item={level.item}
          count={doneCount(level)}
          current={isCurrent}
          ancestor={!isCurrent}
          fold={
            hasChildren
              ? { open, onToggle: () => setClosed(flip(closed, level.item.key)) }
              : undefined
          }
          onOpen={onOpen}
        />
        {open && (
          <ul>
            {childrenOf(level, index)}
            {isCurrent && level.childrenMore && (
              <li>
                <p className="tk-tree-note">More in {sourceName} than listed here</p>
              </li>
            )}
          </ul>
        )}
      </li>
    );
  };

  return (
    <section className="tk-sec" aria-label="Hierarchy">
      <h4>Hierarchy</h4>
      <ul className="tk-tree">{branch(0)}</ul>
      {loading && <Skeleton label="Loading the tickets above this one" rows={1} />}
      {failed && !loading && (
        <p className="tk-quiet">Couldn't load every ticket above this one from {sourceName}.</p>
      )}
    </section>
  );
}

interface TreeRowProps {
  item: TicketSubtask;
  count: string | null;
  current?: boolean;
  ancestor?: boolean;
  fold?: { open: boolean; onToggle: () => void } | undefined;
  onOpen: (key: string) => void;
}

function TreeRow({ item, count, current, ancestor, fold, onOpen }: TreeRowProps) {
  const content = (
    <>
      {shownType(item.type) && <span className="tk-tree-type">{item.type}</span>}
      <span className="tk-key">{item.key}</span>
      <span className="tk-tree-title">{item.title}</span>
      {count && <span className="tk-tree-count">{count}</span>}
      <StatusBadge status={item.status} name={item.statusName} />
    </>
  );
  const rowClass = ['tk-tree-row', current ? 'current' : '', ancestor ? 'ancestor' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={rowClass}>
      {fold ? (
        <button
          type="button"
          className="tk-tree-fold"
          aria-expanded={fold.open}
          aria-label={`${fold.open ? 'Hide' : 'Show'} the work under ${item.key}`}
          onClick={fold.onToggle}
        >
          <ChevronIcon />
        </button>
      ) : (
        <span className="tk-tree-fold" aria-hidden="true" />
      )}
      {current ? (
        <span className="tk-tree-open" aria-current="true">
          {content}
        </span>
      ) : (
        <button
          type="button"
          className="tk-tree-open"
          aria-label={rowLabel(item, count)}
          onClick={() => onOpen(item.key)}
        >
          {content}
        </button>
      )}
    </div>
  );
}

const SUBTASK_TYPE = /^sub-?task$/i;

function shownType(type: string | undefined): boolean {
  return type !== undefined && !SUBTASK_TYPE.test(type);
}

function rowLabel(item: TicketSubtask, count: string | null): string {
  const name = [item.type, item.key, item.title].filter(Boolean).join(' ');
  return [name, item.statusName, count].filter(Boolean).join(', ');
}
