import './all-threads.css';
import '../ui/data-table.css';
import { lazy, Suspense, useId, useState } from 'react';
import {
  THREAD_GROUP_ORDER,
  THREAD_STATUS_WORDS,
  shownChatTitle,
  threadStartedBy,
  type CampThreadRow,
  type TeammateTag,
} from '@spark-outpost/contracts';
import { ledByText, useCampLeaders } from '../projects/camp-leaders.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { SidebarToggle } from '../conversations/sidebar-layout.tsx';
import { ThreadStatusWord } from '../conversations/ThreadStatusWord.tsx';
import { useModelNamer, type ModelNamer } from '../tasks/model-names.ts';
import { pullRequestFact } from '../tasks/threads-pane.ts';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { clearStatuses, toggleStatus, useAllThreadsFilter } from './all-threads-filter.ts';
import { campThreadGroups, countBy, chatCountText, threadModelText } from './all-threads-model.ts';
import { useAllThreads } from './use-all-threads.ts';

import { defaultSky } from './pinewater/weather.ts';

const WorldMap = lazy(() => import('./pinewater/WorldMap.tsx'));
const CampWorld = lazy(() => import('./pinewater/CampWorld.tsx'));

const COLUMNS = ['Chat', 'Camp', 'Branch', 'Pull request', 'Model'];

function StatusFilters({ counts }: { counts: ReadonlyMap<string, number> | null }) {
  const filter = useAllThreadsFilter();
  return (
    <div className="at-filters" role="group" aria-label="Show chats that are">
      <button
        type="button"
        className="btn xs at-chip"
        aria-pressed={filter.statuses.length === 0}
        onClick={clearStatuses}
      >
        Any status
      </button>
      {THREAD_GROUP_ORDER.map((status) => (
        <button
          key={status}
          type="button"
          className="btn xs at-chip"
          aria-pressed={filter.statuses.includes(status)}
          onClick={() => toggleStatus(status)}
        >
          <ThreadStatusWord status={status} staticWorking />
          <span
            className={counts ? 'at-chip-count' : 'at-chip-count waiting'}
            aria-hidden={!counts}
          >
            {counts ? (counts.get(status) ?? 0) : '0'}
          </span>
        </button>
      ))}
    </div>
  );
}

function PullRequestCell({ row }: { row: CampThreadRow }) {
  const pull = row.pullRequest;
  if (!pull) return <span className="at-none">None yet</span>;
  return (
    <>
      <a
        href={pull.url}
        target="_blank"
        rel="noreferrer"
        aria-label={`Pull request ${pull.number}`}
      >
        #{pull.number}
      </a>
      <span className="at-faint"> · {pullRequestFact(pull)}</span>
    </>
  );
}

interface RowProps {
  row: CampThreadRow;
  leader: TeammateTag | null;
  modelName: ModelNamer;
  onOpenChat: (id: string) => void;
}

function ThreadRowCells({ row, leader, modelName, onOpenChat }: RowProps) {
  const title = shownChatTitle(row.title);
  const startedBy = threadStartedBy(row);
  return (
    <tr data-thread={row.id}>
      <td className="at-title">
        <button type="button" className="at-open" onClick={() => onOpenChat(row.id)}>
          {title}
        </button>
        {startedBy && <span className="at-faint at-started">{startedBy}</span>}
      </td>
      <td>
        {row.camp.name}
        {leader && (
          <span className="at-faint at-lead">
            <TeammateFace face={leader.face} size={14} />
            {ledByText(leader.name)}
          </span>
        )}
      </td>
      <td>{row.branch ? <code>{row.branch}</code> : <span className="at-none">None</span>}</td>
      <td>
        <PullRequestCell row={row} />
      </td>
      <td>{threadModelText(row, modelName)}</td>
    </tr>
  );
}

function ThreadsTable({
  rows,
  onOpenChat,
}: {
  rows: CampThreadRow[];
  onOpenChat: RowProps['onOpenChat'];
}) {
  const modelName = useModelNamer(rows.flatMap((row) => (row.provider ? [row.provider] : [])));
  const leaders = useCampLeaders().byCamp;
  return (
    <div className="dt-scroll at-scroll">
      <table className="dt at-table">
        <thead>
          <tr>
            {COLUMNS.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        {campThreadGroups(rows).map((group) => (
          <tbody key={group.status} data-group={group.status}>
            <tr className="at-group">
              <th scope="colgroup" colSpan={COLUMNS.length}>
                {group.label} <span className="at-faint">· {group.rows.length}</span>
              </th>
            </tr>
            {group.rows.map((row) => (
              <ThreadRowCells
                key={row.id}
                row={row}
                leader={leaders.get(row.camp.id) ?? null}
                modelName={modelName}
                onOpenChat={onOpenChat}
              />
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function emptyText(filtered: boolean): string {
  return filtered ? 'No chats match these filters.' : 'No open chats in any camp.';
}

export function AllThreadsView({
  onOpenChat,
  onWorldChat,
}: {
  onOpenChat: (id: string) => void;
  onWorldChat: (id: string | null) => void;
}) {
  const [mode, setMode] = useState<'list' | 'atlas' | 'world'>('list');
  const [sky, onSky] = useState(defaultSky);
  const [arrival, setArrival] = useState<string | null>(null);
  function enter(camp: string | null) {
    setArrival(camp);
    setMode('world');
  }
  const titleId = useId();
  const filter = useAllThreadsFilter();
  const threads = useAllThreads(filter.camp, filter.statuses);
  const all = useAllThreads(filter.camp, []);
  const counts = all.data ? countBy(all.data, (row) => row.status) : null;
  const rows = threads.data ?? [];
  const filtered = filter.camp !== null || filter.statuses.length > 0;
  const shown = filter.statuses.map((status) => THREAD_STATUS_WORDS[status]).join(', ');
  return (
    <main className="main all-threads" aria-labelledby={titleId}>
      <header className="head chat-head">
        <SidebarToggle />
        <h1 id={titleId} className="chat-title">
          Lookout
        </h1>
        {threads.data && (
          <span className="at-faint at-total" role="status">
            {chatCountText(rows.length)}
            {shown && ` · ${shown}`}
          </span>
        )}
        <div className="at-views" role="group" aria-label="Lookout views">
          <button
            type="button"
            className="btn xs ghost"
            aria-pressed={mode === 'list'}
            onClick={() => setMode('list')}
          >
            List view
          </button>
          <button
            type="button"
            className="btn xs ghost"
            aria-pressed={mode === 'atlas'}
            onClick={() => setMode('atlas')}
          >
            World map
          </button>
          <button
            type="button"
            className="btn xs ghost"
            aria-pressed={mode === 'world'}
            onClick={() => enter(null)}
          >
            Camp world
          </button>
        </div>
      </header>
      <div className="at-body">
        <StatusFilters counts={counts} />
        {threads.data ? (
          mode !== 'list' ? (
            <Suspense fallback={<Skeleton label="Opening map" shape="list" rows={6} />}>
              {mode === 'atlas' ? (
                <WorldMap
                  sky={sky}
                  onSky={onSky}
                  rows={rows}
                  filtered={filtered}
                  onOpenChat={onOpenChat}
                  onWorldChat={onWorldChat}
                  onEnter={enter}
                />
              ) : (
                <CampWorld
                  sky={sky}
                  onSky={onSky}
                  rows={rows}
                  arrival={arrival}
                  onOpenChat={onOpenChat}
                  onWorldChat={onWorldChat}
                  onExit={() => setMode('list')}
                />
              )}
            </Suspense>
          ) : rows.length > 0 ? (
            <ThreadsTable rows={rows} onOpenChat={onOpenChat} />
          ) : (
            <p className="at-empty">{emptyText(filtered)}</p>
          )
        ) : (
          <QueryWait query={threads} what="chats">
            <Skeleton label="Loading chats" shape="list" rows={6} />
          </QueryWait>
        )}
      </div>
    </main>
  );
}
