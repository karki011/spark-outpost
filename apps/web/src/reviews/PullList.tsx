import { useState } from 'react';
import { webLink } from '../links/web-link.ts';
import {
  highlightParts,
  rowMeta,
  rowWhere,
  searchAllUrl,
  type PullRow,
  type RowGroup,
} from './pull-rows.ts';
import { waitsOn } from './ready-model.ts';
import { ReviewIcon } from './review-icons.tsx';
import { rowStatus, type ReviewStatus } from './review/review-model.ts';

export function StatusMark({ status }: { status: ReviewStatus }) {
  return (
    <>
      <span className="rv-st" data-tone={status.tone}>
        <ReviewIcon name={status.icon} />
        {status.word}
      </span>
      {status.sub.length > 0 && (
        <span className="rv-row-sub">
          {status.sub.map((part, index) => (
            <span key={part.text}>
              {index > 0 && ' · '}
              <span data-hot={part.hot ? '' : undefined}>{part.text}</span>
            </span>
          ))}
        </span>
      )}
    </>
  );
}

function waitingLine(row: PullRow): string | null {
  const blocker = row.item?.ready?.state === 'almost' ? row.item.ready.blockers[0] : undefined;
  return row.item && blocker ? waitsOn(row.item, blocker).label : null;
}

interface RowProps {
  row: PullRow;
  open: boolean;
  terms: readonly string[];
  now: number;
  onOpen: (row: PullRow) => void;
}

function Row({ row, open, terms, now, onOpen }: RowProps) {
  const status = rowStatus(row.review);
  const waits = waitingLine(row);
  return (
    <li>
      <button
        type="button"
        className="rv-row"
        data-id={row.id}
        data-new={row.fresh ? '' : undefined}
        aria-current={open ? 'true' : undefined}
        onClick={() => onOpen(row)}
      >
        <span className="rv-dot" aria-hidden="true" />
        <span className="rv-row-main">
          <span className="rv-row-title">
            {row.fresh && <span className="sr-only">New: </span>}
            {highlightParts(row.title, terms).map((part, index) =>
              part.hit ? <strong key={index}>{part.text}</strong> : part.text,
            )}
          </span>
          <span className="rv-row-meta">
            <b>{rowWhere(row)}</b> · {rowMeta(row, now).join(' · ')}
            {waits && ` · ${waits}`}
          </span>
        </span>
        {status && (
          <span className="rv-row-status">
            <StatusMark status={status} />
          </span>
        )}
      </button>
    </li>
  );
}

interface PullListProps {
  groups: readonly RowGroup[];
  openId: string | null;
  terms: readonly string[];
  query: string;
  now: number;
  empty: string;
  onOpen: (row: PullRow) => void;
}

export function PullList({ groups, openId, terms, query, now, empty, onOpen }: PullListProps) {
  const searching = terms.length > 0;
  const [expanded, setExpanded] = useState<string[]>([]);
  const visible = (group: RowGroup) =>
    searching || expanded.includes(group.key) || group.rows.length <= 3
      ? group.rows
      : group.rows.slice(0, 3);

  const [previous, setPrevious] = useState(openId);
  const hiddenGroup =
    !searching && openId
      ? groups.find((g) => g.rows.findIndex((r) => r.id === openId) >= 3)?.key
      : undefined;
  const [priorGroup, setPriorGroup] = useState<string>();
  if (previous !== openId || priorGroup !== hiddenGroup) {
    setPrevious(openId);
    setPriorGroup(hiddenGroup);
    if (hiddenGroup && !expanded.includes(hiddenGroup)) setExpanded([...expanded, hiddenGroup]);
  }
  const searchAll = searching ? webLink(searchAllUrl(query)) : undefined;
  return (
    <>
      {groups.length === 0 && <p className="rv-list-empty">{empty}</p>}
      {groups.map((group) => (
        <section key={group.key} aria-label={group.label}>
          <h2 className="rv-grp">
            {group.label}
            <span className="rv-n">{group.rows.length}</span>
            {!searching && group.rows.length > 3 && (
              <button
                type="button"
                className="btn xs rv-expand"
                aria-expanded={expanded.includes(group.key)}
                onClick={() =>
                  setExpanded((current) =>
                    current.includes(group.key)
                      ? current.filter((key) => key !== group.key)
                      : [...current, group.key],
                  )
                }
              >
                {expanded.includes(group.key) ? 'Show less' : 'View all ' + group.rows.length}
              </button>
            )}
          </h2>
          <ul className="rv-rows">
            {visible(group).map((row) => (
              <Row
                key={row.id}
                row={row}
                open={row.id === openId}
                terms={terms}
                now={now}
                onOpen={onOpen}
              />
            ))}
          </ul>
        </section>
      ))}
      {searchAll && (
        <a className="rv-row rv-row-all" href={searchAll} target="_blank" rel="noreferrer">
          <span className="rv-dot" aria-hidden="true" />
          <span className="rv-row-main">Search all of GitHub for “{query.trim()}”</span>
          <ReviewIcon name="out" />
        </a>
      )}
    </>
  );
}
