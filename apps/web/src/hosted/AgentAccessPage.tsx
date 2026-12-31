import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AgentToken, AgentTokenList } from '@spark-outpost/contracts';
import { DisconnectDialog } from '../connectors/DisconnectDialog.tsx';
import { CheckIcon, ClockIcon } from '../ui/icons.tsx';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { relativeTime } from '../ui/relative-time.ts';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { agentTokenKeys, createAgentTokensApi } from './agent-tokens-api.ts';
import { AgentTokenDialog, SCOPE_WORDS, type AgentRepository } from './AgentTokenDialog.tsx';
import { createHostedRunApi, hostedRunKeys } from './hosted-run-api.ts';

type Editing = { kind: 'create' } | { kind: 'revoke'; token: AgentToken } | null;

function dateOf(iso: string, now: number): string {
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: sameYear ? undefined : 'numeric',
  });
}

function mayLine(token: AgentToken): string {
  const words = token.scopes.map((scope) => SCOPE_WORDS[scope]);
  if (token.pullRequests) words.push('Opens pull requests');
  return words.join(', ');
}

function whenLine(token: AgentToken, now: number, expired: boolean): string {
  const expiry = `${expired ? 'Expired' : 'Expires'} ${dateOf(token.expiresAt, now)}`;
  const used = token.lastUsedAt ? `last used ${relativeTime(token.lastUsedAt, now)}` : 'never used';
  return `${expiry} · ${used}`;
}

function TokenRow({
  token,
  repositoryName,
  now,
  onRevoke,
}: {
  token: AgentToken;
  repositoryName: (id: string) => string;
  now: number;
  onRevoke: (token: AgentToken) => void;
}) {
  const nameId = `at-${token.id}`;
  const expired = new Date(token.expiresAt).getTime() <= now;
  return (
    <li className="hp-row" aria-labelledby={nameId}>
      <div className="hp-text">
        <h3 id={nameId}>{token.name}</h3>
        <p>{token.repositories.map(repositoryName).join(', ')}</p>
        <p>{mayLine(token)}</p>
        <p>{whenLine(token, now, expired)}</p>
        {!token.yours && token.owner && <p>Owner: {token.owner}</p>}
      </div>
      <span className={expired ? 'hp-state' : 'hp-state on'}>
        {expired ? <ClockIcon /> : <CheckIcon />}
        {expired ? 'Expired' : 'Active'}
      </span>
      <div className="hp-actions">
        <button
          type="button"
          className="btn line sm"
          data-agent-token={token.id}
          aria-label={`Revoke ${token.name}`}
          onClick={() => onRevoke(token)}
        >
          Revoke
        </button>
      </div>
    </li>
  );
}

export function AgentAccessPage() {
  const client = useQueryClient();
  const now = useMinuteClock();
  const agentTokensApi = usePlaceApi(createAgentTokensApi);
  const hostedRunApi = usePlaceApi(createHostedRunApi);
  const tokens = useQuery({ queryKey: agentTokenKeys.all, queryFn: agentTokensApi.list });
  const options = useQuery({ queryKey: hostedRunKeys.options, queryFn: hostedRunApi.options });
  const createRef = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const shown = useRef<Editing>(null);
  const show = (next: Editing) => {
    shown.current = next;
    setEditing(next);
  };
  const finish = (started: Editing, focus: () => HTMLElement | null) => {
    if (!started || shown.current !== started) return;
    show(null);
    requestAnimationFrame(() => focus()?.focus());
  };
  const focusCreate = () => createRef.current;
  const focusRevoke = (token: AgentToken) => () =>
    document.querySelector<HTMLElement>(`[data-agent-token="${token.id}"]`) ?? createRef.current;

  const revoke = useMutation({
    mutationFn: (started: Extract<Editing, { kind: 'revoke' }>) =>
      agentTokensApi.revoke(started.token.id),
    onSuccess: (_data, started) => {
      client.setQueryData<AgentTokenList>(agentTokenKeys.all, (list) =>
        list ? { tokens: list.tokens.filter((each) => each.id !== started.token.id) } : list,
      );
      void client.invalidateQueries({ queryKey: agentTokenKeys.all });
      finish(started, focusCreate);
    },
    onError: (_error, started) => finish(started, focusRevoke(started.token)),
  });

  const names = new Map((options.data?.repositories ?? []).map((each) => [each.id, each.name]));
  const repositoryName = (id: string) => names.get(id) ?? id;
  const repositories: readonly AgentRepository[] | null = options.data?.repositories ?? null;
  const openCreate = () => {
    if (!revoke.isPending) revoke.reset();
    show({ kind: 'create' });
  };

  return (
    <main className="page hp" aria-labelledby="at-title">
      <header className="hp-head">
        <h2 id="at-title">Agent access</h2>
        <p>
          An agent token lets an outside agent start coding runs on the repositories you choose,
          through <code>/api/agent/runs</code> or the MCP endpoint <code>/api/agent/mcp</code>.
          Approval cards from those runs still wait for people here.
        </p>
        <div>
          <button ref={createRef} type="button" className="btn primary sm" onClick={openCreate}>
            Create agent token
          </button>
        </div>
      </header>
      <div className="hp-body">
        {tokens.data ? (
          tokens.data.tokens.length === 0 ? (
            <p className="at-empty">No agent tokens yet.</p>
          ) : (
            <ul className="hp-list" aria-label="Agent tokens">
              {tokens.data.tokens.map((token) => (
                <TokenRow
                  key={token.id}
                  token={token}
                  repositoryName={repositoryName}
                  now={now}
                  onRevoke={(next) => show({ kind: 'revoke', token: next })}
                />
              ))}
            </ul>
          )
        ) : (
          <QueryWait query={tokens} what="the agent tokens">
            <Skeleton label="Loading agent tokens" shape="list" rows={2} />
          </QueryWait>
        )}
        {revoke.isError && (
          <p className="hp-error" role="alert">
            Could not revoke the token: {revoke.error.message}
          </p>
        )}
      </div>
      {editing?.kind === 'create' && (
        <AgentTokenDialog
          repositories={repositories}
          repositoriesFailure={
            options.isError ? `Could not load repositories: ${options.error.message}` : null
          }
          onCreated={() => void client.invalidateQueries({ queryKey: agentTokenKeys.all })}
          onClose={() => finish(editing, focusCreate)}
        />
      )}
      {editing?.kind === 'revoke' && (
        <DisconnectDialog
          copy={{
            title: `Revoke ${editing.token.name}?`,
            text: 'The agent using it is refused at once. Runs it started keep going and stay in Spark Run.',
          }}
          confirmLabel="Revoke"
          onCancel={() => finish(editing, focusRevoke(editing.token))}
          busy={revoke.isPending}
          onConfirm={() => {
            if (!revoke.isPending) revoke.mutate(editing);
          }}
        />
      )}
    </main>
  );
}
