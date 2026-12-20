import './all-threads.css';
import { useNavigation } from '../app/navigation/navigation-context.ts';
import { ChatFace } from '../brand/ChatFace.tsx';
import { AgentMark } from '../brand/ProviderMark.tsx';
import { providerName } from '../chat/provider-name.ts';
import { ChevronIcon, GlobeIcon, SearchIcon, StrokeIcon } from '../ui/icons.tsx';
import { LookoutWelcome } from './LookoutWelcome.tsx';
import { LookoutResults } from './LookoutResults.tsx';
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

const ACTION = {
  needs_you: 'Respond',
  ready_for_review: 'Review',
  working: 'View',
  held: 'Open',
  done: 'Open',
};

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
  if (!pull) return null;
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
    <tr
      data-thread={row.id}
      onClick={(event) => {
        if (
          event.target instanceof Element &&
          !event.target.closest('button, a') &&
          !window.getSelection()?.toString()
        )
          onOpenChat(row.id);
      }}
    >
      <td>
        <div className="at-chat">
          {leader ? (
            <TeammateFace face={leader.face} size={28} />
          ) : (
            <ChatFace chatId={row.id} size="strip" />
          )}
          <div className="at-copy">
            <button
              type="button"
              title={title}
              className="at-open"
              onClick={() => onOpenChat(row.id)}
            >
              {title}
            </button>
            <div
              className="at-detail"
              title={[row.camp.name, startedBy, row.branch].filter(Boolean).join(' · ')}
            >
              {row.pullRequest && (
                <>
                  <PullRequestCell row={row} /> ·{' '}
                </>
              )}
              {row.camp.name}
              {startedBy && <> · {startedBy}</>}
              {leader && <> · {ledByText(leader.name)}</>}
              {row.branch && (
                <>
                  {' '}
                  · <code>{row.branch}</code>
                </>
              )}
            </div>
          </div>
        </div>
      </td>
      <td className="at-agent">
        {row.provider && (
          <span title={threadModelText(row, modelName)}>
            <AgentMark provider={row.provider} size={16} />
            {providerName(row.provider)}
          </span>
        )}
      </td>
      <td className="at-action">
        <span aria-hidden="true">
          {ACTION[row.status]} <ChevronIcon />
        </span>
      </td>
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
    <div className="at-scroll">
      <table className="at-table" aria-label="Chats by status">
        <colgroup>
          <col />
          <col className="at-provider-col" />
          <col className="at-action-col" />
        </colgroup>
        {campThreadGroups(rows).map((group) => (
          <tbody key={group.status} data-group={group.status}>
            <tr className="lookout-group">
              <th scope="colgroup" colSpan={3}>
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
  const { search } = useNavigation();
  const filter = useAllThreadsFilter();
  const [filtersVisible, setFiltersVisible] = useState(filter.statuses.length > 0);
  const [sky, onSky] = useState(defaultSky);
  const [arrival, setArrival] = useState<string | null>(null);
  function enter(camp: string | null) {
    setArrival(camp);
    setMode('world');
  }
  const titleId = useId();
  const threads = useAllThreads(filter.camp, filter.statuses);
  const all = useAllThreads(filter.camp, []);
  const counts = all.data ? countBy(all.data, (row) => row.status) : null;
  const rows = threads.data ?? [];
  const filtered = filter.camp !== null || filter.statuses.length > 0;
  const shown = filter.statuses.map((status) => THREAD_STATUS_WORDS[status]).join(', ');
  return (
    <main className="main all-threads" data-list={mode === 'list'} aria-labelledby={titleId}>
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
            aria-label="List view"
            title="List view"
          >
            <StrokeIcon path="M4 6h16M4 12h16M4 18h16" />
          </button>
          <button
            type="button"
            className="btn xs ghost at-map"
            aria-pressed={mode === 'atlas'}
            onClick={() => setMode('atlas')}
            title="World map"
            aria-label="World map"
          >
            <GlobeIcon />
          </button>
          <button
            type="button"
            className="btn xs ghost"
            aria-pressed={mode === 'world'}
            onClick={() => enter(null)}
            title="Camp world"
            aria-label="Camp world"
          >
            <StrokeIcon path="M2 20 12 4l10 16H2Zm6 0 4-7 4 7" />
          </button>
        </div>
        <button
          className={filtered ? 'btn xs soft' : 'btn xs ghost'}
          type="button"
          aria-label="Filter chats"
          title="Filter chats"
          aria-expanded={filtersVisible}
          onClick={() => setFiltersVisible(!filtersVisible)}
        >
          <StrokeIcon path="M3 6h18M6 12h12M10 18h4" />
        </button>
        <button
          className="btn xs ghost"
          type="button"
          aria-label="Search and commands"
          title="Search and commands"
          onClick={() => search()}
        >
          <SearchIcon />
        </button>
      </header>
      <div className="lookout-body" data-mode={mode}>
        {filtersVisible && <StatusFilters counts={counts} />}
        {mode === 'list' && (counts || all.isPending) && (
          <LookoutWelcome counts={counts} onExplore={() => enter(null)} />
        )}
        {threads.data ? (
          mode !== 'list' ? (
            <Suspense fallback={<Skeleton label="Opening map" shape="list" rows={6} />}>
              {mode === 'atlas' ? (
                <WorldMap
                  sky={sky}
                  onSky={onSky}
                  rows={rows}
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
            <>
              {!threads.isPlaceholderData && <LookoutResults rows={rows} onOpenChat={onOpenChat} />}
              <ThreadsTable rows={rows} onOpenChat={onOpenChat} />
            </>
          ) : (
            <p className="lookout-empty">{emptyText(filtered)}</p>
          )
        ) : (
          <QueryWait query={threads} what="chats">
            <Skeleton className="lookout-preview" label="Loading chats" shape="list" rows={6} />
          </QueryWait>
        )}
      </div>
    </main>
  );
}
