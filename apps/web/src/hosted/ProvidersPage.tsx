import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { HostedProviders, HostedProviderStatus } from '@spark-outpost/contracts';
import { DisconnectDialog } from '../connectors/DisconnectDialog.tsx';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { CheckIcon } from '../ui/icons.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { relativeTime } from '../ui/relative-time.ts';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { hostedRunKeys } from './hosted-run-api.ts';
import { ProviderKeyDialog } from './ProviderKeyDialog.tsx';
import { createProvidersApi, providerKeys } from './providers-api.ts';

type Editing = { kind: 'key' | 'remove'; provider: HostedProviderStatus } | null;

function setLine(provider: HostedProviderStatus, now: number): string {
  if (!provider.keySet) return 'No key yet. Runs can’t use it.';
  const when = provider.setAt ? relativeTime(provider.setAt, now) : null;
  if (provider.setBy && when) return `Set by ${provider.setBy}, ${when}`;
  if (when) return `Set ${when}`;
  return 'Set on the server';
}

function ProviderRow({
  provider,
  now,
  onEdit,
}: {
  provider: HostedProviderStatus;
  now: number;
  onEdit: (editing: Editing) => void;
}) {
  const nameId = `hp-${provider.id}`;
  return (
    <li className="hp-row" aria-labelledby={nameId}>
      <span className="hp-mark" aria-hidden="true">
        {provider.name.charAt(0)}
      </span>
      <div className="hp-text">
        <h3 id={nameId}>{provider.name}</h3>
        <p>{setLine(provider, now)}</p>
      </div>
      <span className={provider.keySet ? 'hp-state on' : 'hp-state'}>
        {provider.keySet && <CheckIcon />}
        {provider.keySet ? 'Key set' : 'No key'}
      </span>
      <div className="hp-actions">
        <button
          type="button"
          className={provider.keySet ? 'btn line sm' : 'btn primary sm'}
          data-provider-key={provider.id}
          aria-label={`${provider.keySet ? 'Replace' : 'Add'} ${provider.name} key`}
          onClick={() => onEdit({ kind: 'key', provider })}
        >
          {provider.keySet ? 'Replace' : 'Add key'}
        </button>
        {provider.keySet && (
          <button
            type="button"
            className="btn line sm"
            aria-label={`Remove ${provider.name} key`}
            onClick={() => onEdit({ kind: 'remove', provider })}
          >
            Remove
          </button>
        )}
      </div>
    </li>
  );
}

export function ProvidersPage() {
  const client = useQueryClient();
  const now = useMinuteClock();
  const providersApi = usePlaceApi(createProvidersApi);
  const providers = useQuery({ queryKey: providerKeys.all, queryFn: providersApi.list });
  const [editing, setEditing] = useState<Editing>(null);
  const shown = useRef<Editing>(null);
  const show = (next: Editing) => {
    shown.current = next;
    setEditing(next);
  };
  const finish = (started: Editing) => {
    if (!started || shown.current !== started) return;
    show(null);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-provider-key="${started.provider.id}"]`)?.focus(),
    );
  };
  const saved = (data: HostedProviders, started: Editing) => {
    client.setQueryData(providerKeys.all, data);
    void client.invalidateQueries({ queryKey: hostedRunKeys.options });
    finish(started);
  };
  const setKey = useMutation({
    mutationFn: ({ started, key }: { started: NonNullable<Editing>; key: string }) =>
      providersApi.setKey(started.provider.id, key),
    onSuccess: (data, { started }) => saved(data, started),
  });
  const removeKey = useMutation({
    mutationFn: (started: NonNullable<Editing>) => providersApi.removeKey(started.provider.id),
    onSuccess: saved,
    onError: (_error, started) => finish(started),
  });
  const edit = (next: Editing) => {
    setKey.reset();
    if (!removeKey.isPending) removeKey.reset();
    show(next);
  };

  return (
    <main className="page hp" aria-labelledby="hp-title">
      <header className="hp-head">
        <h2 id="hp-title">AI providers</h2>
        <p>
          A run uses one provider, and only that provider’s key goes into its agent. Keys are stored
          encrypted on this Spark and never shown again.
        </p>
      </header>
      <div className="hp-body">
        {providers.data ? (
          <ul className="hp-list" aria-label="AI providers">
            {providers.data.providers.map((provider) => (
              <ProviderRow key={provider.id} provider={provider} now={now} onEdit={edit} />
            ))}
          </ul>
        ) : (
          <QueryWait query={providers} what="the AI providers">
            <Skeleton label="Loading AI providers" shape="list" rows={2} />
          </QueryWait>
        )}
        {removeKey.isError && (
          <p className="hp-error" role="alert">
            Could not remove the key: {removeKey.error.message}
          </p>
        )}
      </div>
      {editing?.kind === 'key' && (
        <ProviderKeyDialog
          provider={editing.provider}
          saving={setKey.isPending}
          failure={setKey.isError ? `Could not save the key: ${setKey.error.message}` : null}
          onSave={(key) => setKey.mutate({ started: editing, key })}
          onClose={() => finish(editing)}
        />
      )}
      {editing?.kind === 'remove' && (
        <DisconnectDialog
          copy={{
            title: `Remove the ${editing.provider.name} key?`,
            text: `New runs and follow-ups on ${editing.provider.name} are refused until an admin adds a key again.`,
          }}
          confirmLabel="Remove"
          onCancel={() => finish(editing)}
          onConfirm={() => removeKey.mutate(editing)}
        />
      )}
    </main>
  );
}
