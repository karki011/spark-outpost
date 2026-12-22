import { useId, useMemo, useState } from 'react';
import { agentRefusalWords } from '@spark-outpost/contracts';
import { useCustomAgents } from '../../api/custom-agents.ts';
import { InfoIcon } from '../../ui/icons.tsx';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { relativeTime } from '../../ui/relative-time.ts';
import { RegistryRow } from './RegistryRow.tsx';
import { searchRegistry } from './registry-search.ts';
import type { StartAgentChat } from './StartChatButton.tsx';
import { useAgentInstalls } from './use-agent-installs.ts';
import { useRegistryAgents } from './use-registry-agents.ts';

interface RegistryTabProps {
  onOpenAgent: (agentId: string) => void;
  onStartChat?: StartAgentChat | undefined;
}

function countWords(shown: number, total: number): string {
  if (shown === total) return `${total} agents`;
  return `${shown} of ${total} agents`;
}

export function RegistryTab({ onOpenAgent, onStartChat }: RegistryTabProps) {
  const searchId = useId();
  const [search, setSearch] = useState('');
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [openedAt] = useState(() => Date.now());
  const { list, refresh } = useRegistryAgents();
  const installs = useAgentInstalls();
  const { agents: saved } = useCustomAgents();
  const data = list.data;
  const agents = useMemo(() => data?.agents ?? [], [data]);
  const shown = useMemo(() => searchRegistry(agents, search), [agents, search]);

  const confirm = (registryId: string, open: boolean) =>
    setConfirmingId((current) => {
      if (open) return registryId;
      return current === registryId ? null : current;
    });

  if (!data) {
    return (
      <QueryWait query={list} what="the ACP registry">
        <Skeleton label="Loading the ACP registry" shape="list" rows={5} />
      </QueryWait>
    );
  }
  if (data.state === 'unsupported') {
    return (
      <p className="agent-reg-state">
        <InfoIcon />
        {agentRefusalWords('not_available_here').detail}
      </p>
    );
  }
  const retry = (
    <button
      type="button"
      className="btn line xs"
      disabled={refresh.isPending}
      onClick={() => refresh.mutate()}
    >
      {refresh.isPending ? 'Trying…' : 'Try again'}
    </button>
  );
  if (data.state === 'unavailable') {
    return (
      <p className="agent-reg-state" role="alert">
        <InfoIcon />
        <span>
          Spark couldn’t load the ACP registry. Check your internet connection, or add an agent
          under <b>Your own command</b>.
        </span>
        {retry}
      </p>
    );
  }
  return (
    <div className="agent-registry">
      <div className="agent-reg-bar">
        <label className="sr-only" htmlFor={searchId}>
          Search agents
        </label>
        <input
          id={searchId}
          type="search"
          className="inp"
          placeholder={`Search ${agents.length} agents`}
          value={search}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !search) return;
            event.preventDefault();
            setSearch('');
          }}
        />
        <span className="note" role="status">
          {countWords(shown.length, agents.length)}
        </span>
      </div>
      {data.state === 'stale' && (
        <p className="agent-reg-state" role="status">
          <InfoIcon />
          <span>
            Spark couldn’t reach the ACP registry, so this list may be out of date.
            {data.fetchedAt && ` Last loaded ${relativeTime(data.fetchedAt)}.`}
          </span>
          {retry}
        </p>
      )}
      {agents.length === 0 ? (
        <p className="agent-reg-state">The ACP registry lists no agents right now.</p>
      ) : shown.length === 0 ? (
        <p className="agent-reg-state">
          No agent matches “{search.trim()}”.{' '}
          <button type="button" className="btn line xs" onClick={() => setSearch('')}>
            Clear search
          </button>
        </p>
      ) : (
        <ul className="agent-reg-list" aria-label="Agents in the ACP registry">
          {shown.map((entry) => (
            <RegistryRow
              key={entry.registryId}
              entry={entry}
              install={
                installs.find(
                  (item) => item.registryId === entry.registryId && item.kind === 'install',
                ) ?? null
              }
              saved={saved.find((item) => item.registryId === entry.registryId) ?? null}
              openedAt={openedAt}
              confirming={confirmingId === entry.registryId}
              onConfirming={(open) => confirm(entry.registryId, open)}
              onOpenAgent={onOpenAgent}
              onStartChat={onStartChat}
              onLookAgain={() => void list.refetch()}
            />
          ))}
        </ul>
      )}
      <p className="note">
        Agents come from the public ACP registry, not from Spark. Spark loads its list at most once
        a day and never updates an agent on its own.
      </p>
    </div>
  );
}
