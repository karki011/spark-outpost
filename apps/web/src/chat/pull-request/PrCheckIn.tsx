import { ClockIcon } from '../../ui/icons.tsx';
import { ChoicePicker } from '../../ui/ChoicePicker.tsx';
import { useState } from 'react';
import { usePaneRemote } from '../../phone/use-pane-remote.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  checkTimes,
  conditionLabels,
  checkCondition,
  type CheckEdit,
  type CheckTiming,
  type PrWatch,
} from '@spark-outpost/contracts';
import { createPrFollowUpApi, prWatchesKey } from './pr-follow-up-api.ts';
import './pr-check-in.css';

function local(at: string, zone?: string) {
  return new Date(at).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: zone,
  });
}

function localInput(at: string) {
  const date = new Date(at);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function Editor({
  watch,
  save,
  busy,
}: {
  watch: PrWatch;
  save: (change: CheckEdit['change']) => void;
  busy: boolean;
}) {
  const current = watch.checkIn;
  const timing = current?.timing;
  const [choice, setChoice] = useState<
    Exclude<CheckTiming['kind'], 'until'> | keyof typeof conditionLabels | 'delay'
  >(
    current && !current.finished && timing
      ? timing.kind === 'until'
        ? timing.condition
        : timing.kind
      : 'delay',
  );
  const [minutes, setMinutes] = useState(30);
  const [at, setAt] = useState(timing?.kind === 'once' ? localInput(timing.at) : '');
  const [time, setTime] = useState(timing?.kind === 'weekdays' ? timing.time : '09:00');
  const [lookout, setLookout] = useState(current?.lookout ?? false);
  const zone =
    timing?.kind === 'weekdays' ? current!.zone : Intl.DateTimeFormat().resolvedOptions().timeZone;
  const next =
    choice === 'weekdays' && time ? checkTimes({ kind: 'weekdays', time }, new Date(), zone) : [];
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!watch.headSha || busy) return;
        const when: CheckTiming =
          choice === 'passing' || choice === 'approved' || choice === 'both'
            ? { kind: 'until', condition: choice }
            : choice === 'checks'
              ? { kind: 'checks' }
              : choice === 'weekdays'
                ? { kind: 'weekdays', time }
                : {
                    kind: 'once',
                    at:
                      choice === 'delay'
                        ? new Date(Date.now() + 60000 * minutes).toISOString()
                        : new Date(at).toISOString(),
                  };
        save({
          kind: 'save',
          plan: {
            head: watch.headSha,
            timing: when,
            lookout,
            zone: choice === 'weekdays' ? zone : Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
        });
      }}
    >
      <span>
        Check CI and reviews for {watch.headSha?.slice(0, 7)}. A new commit stops this follow-up.
      </span>
      <ChoicePicker
        label="When"
        value={choice}
        onChange={(id) => setChoice(id as typeof choice)}
        choices={[
          { id: 'delay', label: 'In a few minutes' },
          { id: 'once', label: 'At a specific time' },
          { id: 'checks', label: 'When checks finish' },
          ...checkCondition.options.map((id) => ({ id, label: conditionLabels[id] })),
          { id: 'weekdays', label: 'Weekdays' },
        ]}
      />
      {choice === 'delay' && (
        <label>
          Minutes{' '}
          <input
            type="number"
            min={1}
            max={525600}
            required
            value={minutes || ''}
            onChange={(e) => setMinutes(Number(e.target.value))}
          />
        </label>
      )}
      {choice === 'once' && (
        <label>
          Local time{' '}
          <input
            type="datetime-local"
            required
            value={at}
            onChange={(e) => setAt(e.target.value)}
          />
        </label>
      )}
      {choice === 'weekdays' && (
        <>
          <label>
            Time{' '}
            <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
          <span>
            {zone} · {next.map((t) => local(t, zone)).join(' · ')}
          </span>
        </>
      )}
      <label>
        <input type="checkbox" checked={lookout} onChange={(e) => setLookout(e.target.checked)} />{' '}
        Also show in Lookout
      </label>
      <button className="btn primary sm" disabled={busy}>
        Save follow-up
      </button>
    </form>
  );
}

function conditionProgress(watch: PrWatch) {
  const plan = watch.checkIn;
  if (!plan || plan.timing.kind !== 'until') return null;
  if (watch.pollProblem || watch.lastError || watch.headSha !== plan.head)
    return 'Checking revision…';
  const { condition } = plan.timing;
  const ci =
    watch.checks === 'passing' && !watch.details.checkRuns.some((c) => c.state === 'running');
  const approved = watch.review === 'approved';
  return (
    <span className="follow-progress">
      {condition !== 'approved' && (
        <span data-ready={ci}>{ci ? '✓ CI passed' : 'Waiting for CI to pass'}</span>
      )}
      {condition !== 'passing' && (
        <span data-ready={approved}>{approved ? '✓ Approved' : 'Waiting for approval'}</span>
      )}
    </span>
  );
}

export function PullCheck({ watch, inline = false }: { watch: PrWatch; inline?: boolean }) {
  const state = watch.checkIn;
  const active = state && !state.finished;
  const [draft, setDraft] = useState<PrWatch | null>(null);
  const editing = !!draft;
  const stale =
    draft && (draft.headSha !== watch.headSha || draft.checkIn?.version !== state?.version);
  const client = useQueryClient();
  const key = prWatchesKey(watch.conversationId);
  const prFollowUp = usePlaceApi(createPrFollowUpApi);
  const update = useMutation({
    mutationFn: (change: CheckEdit['change']) =>
      prFollowUp.check(watch.conversationId, watch.id, {
        version: (change.kind === 'save' ? draft?.checkIn : state)?.version ?? null,
        change,
      }),
    onSuccess: (list) => {
      client.setQueryData(key, list);
      setDraft(null);
    },
    onError: () => void client.invalidateQueries({ queryKey: key, exact: true }),
  });
  const canManage = usePaneRemote().allows('settings');
  const canSave = canManage && watch.prState === 'open' && !!watch.headSha;
  return (
    <details className="pr-check">
      <summary>
        {inline && (
          <span className="follow-label">
            <ClockIcon />
            Follow-up
          </span>
        )}
        {watch.repo} #{watch.number}
        {inline && active && !state.paused && state.timing.kind === 'until'
          ? conditionProgress(watch)
          : active
            ? ' · ' +
              (state.paused
                ? 'Paused'
                : state.timing.kind === 'until'
                  ? conditionLabels[state.timing.condition]
                  : state.timing.kind === 'checks'
                    ? 'When checks finish'
                    : state.next
                      ? local(state.next, state.zone)
                      : 'Checking')
            : ''}
      </summary>
      {active && (
        <span>
          {state.head.slice(0, 7)} ·{' '}
          {state.timing.kind === 'weekdays' ? 'Weekdays · ' + state.zone + ' · ' : ''}This chat
          {state.lookout ? ' and Lookout' : ''}
        </span>
      )}
      <div>
        {canSave && (
          <button
            type="button"
            className="btn ghost xs"
            onClick={() => setDraft(editing ? null : watch)}
          >
            {editing ? 'Cancel' : active ? 'Edit' : 'Schedule'}
          </button>
        )}
        {canManage && active && (
          <button
            type="button"
            className="btn ghost xs"
            disabled={update.isPending}
            onClick={() => update.mutate({ kind: state.paused ? 'resume' : 'pause' })}
          >
            {state.paused ? 'Resume' : 'Pause'}
          </button>
        )}
        {canManage && state && (
          <button
            type="button"
            className="btn ghost xs"
            disabled={update.isPending}
            onClick={() => update.mutate({ kind: 'remove' })}
          >
            Remove
          </button>
        )}
      </div>
      {stale && canSave && (
        <p role="alert">
          The follow-up or revision changed. Cancel and reopen to edit the latest version.
        </p>
      )}
      {draft && canSave && (
        <Editor watch={draft} save={update.mutate} busy={update.isPending || !!stale} />
      )}
      {update.error && <p role="alert">{update.error.message}</p>}
      {!inline &&
        watch.checkResults?.map((r) => (
          <p key={r.id}>
            {local(r.at)}
            {r.late ? ' · Late' : ''} · {r.message}
          </p>
        ))}
    </details>
  );
}

export function PrCheckIns({ watches }: { watches: PrWatch[] }) {
  const available = watches.filter(
    (w) => w.checkIn || w.checkResults?.length || (w.prState === 'open' && w.headSha),
  );
  if (!available.length) return null;
  return (
    <section className="pr-check-list">
      <strong>Follow-up</strong>
      {available.map((w) => (
        <PullCheck key={w.id} watch={w} />
      ))}
    </section>
  );
}
