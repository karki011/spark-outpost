import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HOSTED_SPARK_STATUS_WORDS, type HostedSpark } from '@spark-outpost/contracts';
import { openOutside, outsideTarget } from '../browser/outside-link.ts';
import { DisconnectDialog } from '../connectors/DisconnectDialog.tsx';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { CheckIcon, ExternalLinkIcon, WarnIcon } from '../ui/icons.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { hostedSparkKeys, hostedSparksApi } from './hosted-sparks-api.ts';
import { useHostedSparkOptions, useHostedSparks } from './use-hosted-sparks.ts';
import './hosted-sparks.css';

export const HOSTED_SPARK_LABEL = 'Hosted Spark';
export const HOSTED_SPARK_ROWS = [HOSTED_SPARK_LABEL, 'Connect a hosted Spark'];
const LEDE =
  'A Spark your team runs on a server. Chats you run there work on a fresh clone of the repository and keep going when this Mac sleeps.';
const PRIVACY =
  'Signing in opens your default browser. Spark keeps the session in the keychain and never sees your password.';

function StatusWord({ spark }: { spark: HostedSpark }) {
  const ok = spark.status === 'connected';
  return (
    <span className="hs-status" data-ok={ok ? '' : undefined}>
      {ok ? <CheckIcon /> : <WarnIcon />}
      {HOSTED_SPARK_STATUS_WORDS[spark.status]}
    </span>
  );
}

function Repositories({ spark }: { spark: HostedSpark }) {
  const options = useHostedSparkOptions(spark.id, spark.status === 'connected');
  if (spark.status !== 'connected') return <dd>Sign in to see them.</dd>;
  if (options.isError) return <dd>{options.error.message}</dd>;
  if (!options.data) {
    return (
      <dd>
        <Skeleton label="Loading its repositories" shape="lines" rows={1} />
      </dd>
    );
  }
  const names = options.data.repositories.map((repository) => repository.name);
  return (
    <dd>
      {names.length > 0 ? names.join(', ') : 'None listed'}
      <span className="hs-help">
        The ones its admin listed. A chat can run there when its project is one of these, or when it
        has no project.
      </span>
      {!options.data.canStart && options.data.reason && (
        <span className="hs-help">{options.data.reason}</span>
      )}
    </dd>
  );
}

function useSparkActions(onRemoved: (message: string | null) => void) {
  const client = useQueryClient();
  const [note, setNote] = useState<string | null>(null);
  const refresh = () => void client.invalidateQueries({ queryKey: hostedSparkKeys.all });
  const signIn = useMutation({
    mutationFn: hostedSparksApi.signIn,
    onSuccess: (flow) => {
      refresh();
      if (flow.authorizeUrl) openOutside(flow.authorizeUrl);
    },
  });
  const cancel = useMutation({ mutationFn: hostedSparksApi.cancelSignIn, onSuccess: refresh });
  const check = useMutation({ mutationFn: hostedSparksApi.check, onSuccess: refresh });
  const signOut = useMutation({
    mutationFn: hostedSparksApi.signOut,
    onSuccess: (result) => {
      setNote(result.message);
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: hostedSparksApi.remove,
    onSuccess: (result) => {
      onRemoved(result.message);
      refresh();
    },
  });
  const busy = signIn.isPending || signOut.isPending || remove.isPending || check.isPending;
  const error = signIn.error ?? cancel.error ?? signOut.error ?? remove.error ?? check.error;
  return { note, busy, error, signIn, cancel, signOut, remove, check };
}

interface SparkCardProps {
  spark: HostedSpark;
  onRemoved: (message: string | null) => void;
}

function SparkCard({ spark, onRemoved }: SparkCardProps) {
  const actions = useSparkActions(onRemoved);
  const waiting = spark.signIn.status === 'waiting';
  const signedIn = spark.status === 'connected' || spark.status === 'unreachable';
  const [removing, setRemoving] = useState(false);
  const titleId = `hs-name-${spark.id}`;
  const unreachable = spark.status === 'unreachable';
  const checkedOnOpen = useRef(false);
  const { check } = actions;
  useEffect(() => {
    if (!unreachable || checkedOnOpen.current) return;
    checkedOnOpen.current = true;
    check.mutate(spark.id);
  }, [unreachable, check, spark.id]);
  return (
    <section className="hs-card" aria-labelledby={titleId}>
      <dl className="hs-facts">
        <dt>Name</dt>
        <dd id={titleId} className="hs-name">
          {spark.name}
        </dd>
        <dt>Address</dt>
        <dd className="hs-mono">{spark.origin}</dd>
        <dt>Status</dt>
        <dd>
          <StatusWord spark={spark} />
          {spark.statusMessage && spark.status !== 'connected' && (
            <span className="hs-help">{spark.statusMessage}</span>
          )}
        </dd>
        {spark.email && (
          <>
            <dt>Signed in</dt>
            <dd>{spark.role ? `${spark.email} · ${spark.role}` : spark.email}</dd>
          </>
        )}
        <dt>Repositories</dt>
        <Repositories spark={spark} />
      </dl>
      {waiting ? (
        <div className="hs-wait" role="group" aria-label={`Sign in to ${spark.name}`}>
          <p className="hs-help">
            Finish in your browser: {spark.name} asks you to allow Spark Outpost, then sends you
            back here.
          </p>
          <div className="hs-buttons">
            {spark.signIn.authorizeUrl && (
              <a
                className="btn line sm"
                href={spark.signIn.authorizeUrl}
                target={outsideTarget()}
                rel="noreferrer"
              >
                Open the sign-in page again
                <ExternalLinkIcon />
              </a>
            )}
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => actions.cancel.mutate(spark.id)}
            >
              Cancel
            </button>
          </div>
          <p className="hs-status" role="status">
            <WarnIcon />
            Waiting for you to finish in the browser
          </p>
        </div>
      ) : (
        <div className="hs-buttons">
          <a className="btn line sm" href={spark.origin} target={outsideTarget()} rel="noreferrer">
            Open in browser
            <ExternalLinkIcon />
          </a>
          {unreachable && (
            <button
              type="button"
              className="btn primary sm"
              disabled={actions.busy}
              onClick={() => actions.check.mutate(spark.id)}
            >
              {actions.check.isPending ? 'Checking…' : 'Check again'}
            </button>
          )}
          {signedIn ? (
            <button
              type="button"
              className="btn line sm"
              disabled={actions.busy}
              onClick={() => actions.signOut.mutate(spark.id)}
            >
              Sign out
            </button>
          ) : (
            <button
              type="button"
              className="btn primary sm"
              disabled={actions.busy}
              onClick={() => actions.signIn.mutate(spark.id)}
            >
              {spark.status === 'new' ? 'Sign in' : 'Sign in again'}
            </button>
          )}
          <button
            type="button"
            className="btn line sm"
            disabled={actions.busy}
            aria-label={`Remove ${spark.name}`}
            onClick={() => setRemoving(true)}
          >
            Remove
          </button>
        </div>
      )}
      {[
        !waiting && spark.signIn.status === 'failed' ? spark.signIn.message : null,
        actions.note,
        actions.error?.message ?? null,
      ].map(
        (line, index) =>
          line && (
            <p key={index} className="hs-error" role="alert">
              {line}
            </p>
          ),
      )}
      {removing && (
        <DisconnectDialog
          copy={{
            title: `Remove ${spark.name}?`,
            text: `Spark signs this Mac out of ${spark.name}. Its cloud chats stay in your list, and nothing on ${spark.name} is deleted.`,
          }}
          confirmLabel="Remove"
          onCancel={() => setRemoving(false)}
          onConfirm={() => {
            setRemoving(false);
            actions.remove.mutate(spark.id);
          }}
        />
      )}
    </section>
  );
}

function AddSpark({ first }: { first: boolean }) {
  const client = useQueryClient();
  const [address, setAddress] = useState('');
  const add = useMutation({
    mutationFn: async (value: string) => {
      const spark = await hostedSparksApi.add(value);
      const flow = await hostedSparksApi.signIn(spark.id);
      return flow;
    },
    onSuccess: (flow) => {
      setAddress('');
      if (flow.authorizeUrl) openOutside(flow.authorizeUrl);
    },
    onSettled: () => void client.invalidateQueries({ queryKey: hostedSparkKeys.all }),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (address.trim() === '' || add.isPending) return;
    add.mutate(address);
  };
  return (
    <form className="hs-add" onSubmit={submit}>
      <label className="sr-only" htmlFor="hs-address">
        Hosted Spark address
      </label>
      <input
        id="hs-address"
        className="inp"
        type="url"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        placeholder="https://"
        value={address}
        onChange={(event) => setAddress(event.target.value)}
      />
      <button
        type="submit"
        className={first ? 'btn primary sm' : 'btn line sm'}
        disabled={add.isPending || address.trim() === ''}
      >
        {first ? 'Connect' : 'Connect another'}
      </button>
      {add.isError && (
        <p className="hs-error" role="alert">
          {add.error.message}
        </p>
      )}
    </form>
  );
}

export function HostedSparkSection() {
  const phone = useRemoteClient();
  const { query, sparks } = useHostedSparks();
  const [removedNote, setRemovedNote] = useState<string | null>(null);
  if (phone.remote) {
    return <p className="lede">Connect a hosted Spark on the Mac. It isn’t available here.</p>;
  }
  return (
    <div className="hs-section">
      <p className="lede">{LEDE}</p>
      {query.isError && (
        <p className="hs-error" role="alert">
          {query.error.message}
        </p>
      )}
      {sparks.map((spark) => (
        <SparkCard key={spark.id} spark={spark} onRemoved={setRemovedNote} />
      ))}
      {removedNote && (
        <p className="hs-error" role="alert">
          {removedNote}
        </p>
      )}
      <p className="hs-help">{PRIVACY}</p>
      <AddSpark first={sparks.length === 0} />
    </div>
  );
}
