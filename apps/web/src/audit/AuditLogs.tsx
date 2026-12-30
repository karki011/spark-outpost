import { memo, useId, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type {
  AuditRunSummary,
  ProtocolDirection,
  ProtocolLogEntry,
} from '@spark-outpost/contracts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { ChevronIcon } from '../ui/icons.tsx';
import { useDebouncedValue } from '../ui/use-debounced-value.ts';
import { createAuditApi, auditKeys, type LogFilters } from './audit-api.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import {
  clockTime,
  entrySubagent,
  entrySummary,
  JSON_TOKEN_LIMIT,
  jsonTokens,
  subagentNames,
} from './audit-model.ts';
import { BadgeView, runBadge, type ChainChecks } from './ChainBadge.tsx';
import { EmptyScene } from '../brand/EmptyScene.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';

const DIRECTIONS: { id: ProtocolDirection | 'all'; label: string }[] = [
  { id: 'all', label: 'All entries' },
  { id: 'to_agent', label: 'To agent' },
  { id: 'from_agent', label: 'From agent' },
  { id: 'harness', label: 'Spark' },
];

function Json({ value }: { value: unknown }) {
  const tokens = useMemo(() => jsonTokens(value, JSON_TOKEN_LIMIT), [value]);
  return (
    <pre>
      {tokens.map((token, index) =>
        token.kind === 'plain' ? (
          token.text
        ) : (
          <span key={index} className={`j-${token.kind}`}>
            {token.text}
          </span>
        ),
      )}
    </pre>
  );
}

const DIRECTION_ARROWS: Record<ProtocolLogEntry['direction'], string> = {
  to_agent: '→',
  from_agent: '←',
  harness: '•',
};

const DIRECTION_TITLES: Record<ProtocolLogEntry['direction'], string> = {
  to_agent: 'To agent',
  from_agent: 'From agent',
  harness: 'Spark',
};

const LogRow = memo(function LogRow({
  entry,
  broken,
  subagent,
}: {
  entry: ProtocolLogEntry;
  broken: boolean;
  subagent: string | null;
}) {
  const [open, setOpen] = useState(false);
  const rawId = useId();
  const arrow = DIRECTION_ARROWS[entry.direction];
  return (
    <li className={open ? 'lrow open' : 'lrow'}>
      <button
        type="button"
        className="lrow-h"
        aria-expanded={open}
        aria-controls={rawId}
        onClick={() => setOpen(!open)}
      >
        <span className="lt">{clockTime(entry.at)}</span>
        <span className={`ldir ${entry.direction}`} title={DIRECTION_TITLES[entry.direction]}>
          {arrow}
        </span>
        <span className="ls">
          <span className={`ltype ${entry.kind}`}>{entry.kind}</span>
          {entrySummary(entry, subagent)}
          {entry.unreviewed && <span className="unrev">Ran without review</span>}
        </span>
        <ChevronIcon />
      </button>
      {open && (
        <div className="lraw" id={rawId}>
          <Json value={entry.payload} />
          <div className="lhash">
            <span>seq {entry.seq}</span>
            <span>{entry.at}</span>
            {entry.rpcId && <span>id {entry.rpcId}</span>}
            <span>{entry.sizeBytes} bytes</span>
            <span>prev {entry.prevHash?.slice(0, 12) ?? 'start'}</span>
            <span>hash {entry.hash.slice(0, 12)}</span>
            {entry.truncated && <span className="bad">truncated to 64 KB</span>}
            {broken && <span className="bad">chain broken here or before</span>}
          </div>
        </div>
      )}
    </li>
  );
});

const SPAWNS: LogFilters = {
  direction: 'from_agent',
  method: 'session/update',
  q: 'subagent_spawned',
};

function runOption(run: AuditRunSummary, index: number): string {
  return [`Run ${index + 1}`, run.role, run.model].filter(Boolean).join(' · ');
}

export function AuditLogs({
  runs,
  checks,
}: {
  runs: readonly AuditRunSummary[];
  checks: ChainChecks;
}) {
  const initial = runs.findLast((run) => run.logEntries > 0) ?? runs.at(-1);
  const [runId, setRunId] = useState(initial?.runId ?? '');
  const [direction, setDirection] = useState<ProtocolDirection | 'all'>('all');
  const [method, setMethod] = useState('');
  const [text, setText] = useState('');
  const [subagent, setSubagent] = useState('');
  const q = useDebouncedValue(text, 250);
  const run = runs.find((candidate) => candidate.runId === runId);
  const filters: LogFilters = {
    direction: direction === 'all' ? null : direction,
    method: method || null,
    q,
    subagent: subagent || null,
  };
  const auditApi = usePlaceApi(createAuditApi);
  const spawned = useQuery({
    queryKey: auditKeys.log(runId, SPAWNS),
    queryFn: () => auditApi.log(runId, 0, SPAWNS),
    enabled: runId !== '',
  });
  const known = subagentNames(spawned.data?.entries ?? []);
  const log = useInfiniteQuery({
    queryKey: auditKeys.log(runId, filters),
    queryFn: ({ pageParam }) => auditApi.log(runId, pageParam, filters),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextAfter ?? undefined,
    enabled: runId !== '',
  });
  if (!run) return <EmptyScene>No runs in this chat yet.</EmptyScene>;
  const entries = log.data?.pages.flatMap((page) => page.entries) ?? [];
  const subagents = new Map([...known, ...subagentNames(entries)]);
  const check = checks.get(run.runId);
  const brokenFrom = check && !check.intact ? (check.firstBrokenSeq ?? 0) : Infinity;

  return (
    <>
      <div className="lf">
        <ChoicePicker
          label="Run"
          choices={runs.map((candidate, index) => ({
            id: candidate.runId,
            label: runOption(candidate, index),
          }))}
          value={runId}
          onChange={(id) => {
            setRunId(id);
            setMethod('');
            setSubagent('');
          }}
        />
        <ChoicePicker
          label="Direction"
          choices={DIRECTIONS}
          value={direction}
          onChange={(id) => {
            const next = DIRECTIONS.find((option) => option.id === id);
            if (next) setDirection(next.id);
          }}
        />
        <ChoicePicker
          label="Method"
          choices={[
            { id: '', label: 'All methods' },
            ...run.methods.map((name) => ({ id: name, label: name })),
          ]}
          value={method}
          onChange={setMethod}
        />
        {known.size > 0 && (
          <ChoicePicker
            label="Agent"
            choices={[
              { id: '', label: 'All agents' },
              ...[...known].map(([id, name]) => ({ id, label: `Sub-agent ${name}` })),
            ]}
            value={subagent}
            onChange={setSubagent}
          />
        )}
        <input
          className="lf-q"
          type="search"
          placeholder="Filter by text"
          aria-label="Filter by text"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      <div className="lbar">
        <BadgeView badge={runBadge(run, check)} />
        <span className="lcount" role="status">
          {log.isPending
            ? `${run.logEntries} messages`
            : `${entries.length}${log.hasNextPage ? '+' : ''} of ${run.logEntries} messages`}
        </span>
      </div>
      <QueryWait query={log} what="the messages">
        <Skeleton label="Reading the messages" shape="list" rows={6} />
      </QueryWait>
      {log.isSuccess && entries.length === 0 && (
        <p className="aud-empty">
          {run.logEntries === 0
            ? 'Nothing was recorded for this run.'
            : 'No messages match. Try another direction, method, or text.'}
        </p>
      )}
      <ul className="llist" aria-label="Protocol messages">
        {entries.map((entry) => (
          <LogRow
            key={entry.seq}
            entry={entry}
            broken={entry.seq >= brokenFrom}
            subagent={entrySubagent(entry, subagents)}
          />
        ))}
      </ul>
      {log.isFetchingNextPage && <Skeleton label="Reading more messages" shape="list" rows={3} />}
      {log.hasNextPage && (
        <button
          type="button"
          className="btn line sm lmore"
          disabled={log.isFetchingNextPage}
          aria-busy={log.isFetchingNextPage}
          onClick={() => void log.fetchNextPage()}
        >
          Load more
        </button>
      )}
    </>
  );
}
