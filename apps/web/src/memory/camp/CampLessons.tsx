import '../history/history.css';
import '../../ui/disclosure.css';
import './camp-lessons.css';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CampLessonItem, CampMemoryAction } from '@spark-outpost/contracts';
import { campMemoryApi } from '../../api/camp-memory.ts';
import { findCommandOf } from '../../ui/find-keys.ts';
import { ChevronIcon } from '../../ui/icons.tsx';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { SwitchSettingRow } from '../../settings/SwitchSettingRow.tsx';

const statusWords = {
  pending: 'For review',
  kept: 'Kept',
  dismissed: 'Dismissed',
  stale: 'Couldn’t verify · Paused',
};

interface LessonProps {
  lesson: CampLessonItem;
  revision: string;
  busy: boolean;
  send: (action: CampMemoryAction) => void;
}

function Lesson({ lesson, revision, busy, send }: LessonProps) {
  const { kind, fingerprint, status, text, evidence } = lesson;
  const [removal, setRemoval] = useState<string | null>(null);
  const identity = `${revision}:${status}:${fingerprint}`;
  const confirming = removal === identity;
  const line = useRef<HTMLLIElement>(null);
  const remove = useRef<HTMLButtonElement>(null);

  const act = (action: 'keep' | 'dismiss' | 'remove' | 'restore') => {
    line.current?.focus();
    setRemoval(null);
    send({ action, kind, fingerprint, revision });
  };

  return (
    <li className="mh-candidate" ref={line} tabIndex={-1} aria-label={text}>
      <div className="mh-candidate-head">
        <span role="status" className="mh-chip">
          {statusWords[status]}
        </span>
        <p className="mh-candidate-text">{text}</p>
      </div>
      <p className="mh-line mh-muted">{evidence}</p>
      <div className="mh-acts">
        {status === 'pending' && (
          <>
            <button
              type="button"
              className="btn sm soft"
              disabled={busy}
              onClick={() => act('keep')}
            >
              Keep
            </button>
            <button type="button" className="btn sm" disabled={busy} onClick={() => act('dismiss')}>
              Dismiss
            </button>
          </>
        )}
        {status === 'dismissed' && (
          <button type="button" className="btn sm" disabled={busy} onClick={() => act('restore')}>
            Restore
          </button>
        )}
        {(status === 'kept' || status === 'stale') && (
          <button
            type="button"
            ref={remove}
            className="btn sm"
            disabled={busy}
            aria-expanded={confirming}
            onClick={() => setRemoval(confirming ? null : identity)}
          >
            Remove
          </button>
        )}
      </div>
      {confirming && (
        <div role="group" aria-label="Remove lesson" className="mh-examples">
          <p className="mh-line">
            Stop using this lesson? If Spark can verify it, you can review it again.
          </p>
          <div className="mh-acts">
            <button
              type="button"
              className="btn sm danger"
              disabled={busy}
              onClick={() => act('remove')}
            >
              Remove lesson
            </button>
            <button
              type="button"
              className="btn sm"
              autoFocus
              onClick={() => {
                setRemoval(null);
                remove.current?.focus();
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

const FIND_FROM = 6;
const campsKey = ['camp-memory'] as const;

function CampPanel({ id }: { id: string }) {
  const client = useQueryClient();
  const lessons = useRef<HTMLDivElement>(null);
  const queryKey = [...campsKey, id];
  const pending = useIsMutating({ mutationKey: queryKey }) > 0;
  const state = useQuery({
    queryKey,
    queryFn: ({ signal }) => campMemoryApi.state(id, signal),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  const change = useMutation({
    mutationKey: queryKey,
    retry: false,
    mutationFn: (action: CampMemoryAction) => campMemoryApi.change(id, action),
    onMutate: () => client.cancelQueries({ queryKey }),
    onSuccess: async (next, input) => {
      await client.cancelQueries({ queryKey });
      if (
        input.action === 'remove' &&
        !next.lessons.some((item) => item.kind === input.kind) &&
        lessons.current?.contains(document.activeElement)
      ) {
        lessons.current.focus();
      }
      client.setQueryData(queryKey, next);
    },
    onError: () => client.invalidateQueries({ queryKey }),
  });
  const data = state.data;
  const error = change.error ?? state.error;
  const busy = pending || state.isFetching;
  const check = () => {
    change.reset();
    void state.refetch();
  };

  return (
    <div className="mh-examples" ref={lessons} tabIndex={-1} aria-busy={busy}>
      <QueryWait query={state} what="camp lessons">
        <Skeleton label="Loading camp lessons" rows={1} />
      </QueryWait>
      {data && (
        <>
          <SwitchSettingRow
            label="Use lessons in this camp"
            hint="Spark checks package.json and lockfiles locally. Only lessons you keep can go to the AI provider for relevant chats in this camp. Turning this off pauses them."
            checked={data.enabled}
            disabled={pending || (!data.enabled && state.isFetching)}
            onChange={(enabled) =>
              change.mutate({ action: enabled ? 'enable' : 'disable', revision: data.revision })
            }
          />
          {error && (
            <p className="mh-error" role="alert">
              {error.message}
            </p>
          )}
          {(data.enabled || error) && (
            <div className="mh-candidate-head">
              <button type="button" className="btn xs line" disabled={busy} onClick={check}>
                Check again
              </button>
              {data.enabled && data.lessons.length === 0 && (
                <p className="mh-line mh-muted">
                  {data.timedOut
                    ? 'The camp took too long to check. Your choices are unchanged. Try again.'
                    : 'No lessons verified. Check the packageManager field in package.json.'}
                </p>
              )}
            </div>
          )}
          {data.enabled && data.lessons.length > 0 && (
            <ul className="mh-candidates">
              {data.lessons.map((lesson) => (
                <Lesson
                  key={lesson.kind}
                  lesson={lesson}
                  revision={data.revision}
                  busy={busy}
                  send={change.mutate}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function useFindShortcut(field: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!field.current || findCommandOf(event) !== 'find') return;
      if (event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      field.current.focus();
      field.current.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [field]);
}

export function CampLessons() {
  const heading = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const list = useQuery({ queryKey: campsKey, queryFn: campMemoryApi.list });
  const camps = list.data?.camps ?? [];
  const many = camps.length > FIND_FROM;
  const wanted = find.trim().toLowerCase();
  const found = camps.filter(({ name }) => name.toLowerCase().includes(wanted));
  const shown = wanted || all ? found : found.slice(0, FIND_FROM);
  useFindShortcut(field);
  return (
    <section className="mh camp-lessons" aria-labelledby={heading}>
      <h2 id={heading} className="mem-title">
        Camp lessons
      </h2>
      <p className="mh-line mh-muted">
        Review package managers and checks for each camp. Spark never runs a script to verify a
        lesson.
      </p>
      <QueryWait query={list} what="camps">
        <Skeleton label="Loading camps" rows={1} />
      </QueryWait>
      {list.data?.camps.length === 0 && <p className="mh-line">Add a camp to get started.</p>}
      {(many || find !== '') && (
        <div className="mem-find">
          <input
            ref={field}
            type="search"
            className="inp"
            aria-label="Find a camp"
            placeholder="Find a camp"
            value={find}
            onChange={(event) => setFind(event.target.value)}
          />
          <span className="mh-line mh-muted" role="status">
            {shown.length} of {camps.length} camps
          </span>
        </div>
      )}
      <div ref={rows} tabIndex={-1}>
        {shown.map(({ id, name }) => {
          const open = selected === id;
          const panel = `${heading}-${id}`;
          return (
            <section
              key={id}
              className="disclosure"
              aria-label={name}
              data-open={open || undefined}
            >
              <div className="disclosure-head">
                <button
                  type="button"
                  className="disclosure-toggle"
                  aria-expanded={open}
                  aria-controls={panel}
                  onClick={() => setSelected(open ? null : id)}
                >
                  <ChevronIcon />
                  <span className="disclosure-title">{name}</span>
                </button>
              </div>
              <div className="disclosure-body" id={panel} hidden={!open}>
                {open && <CampPanel id={id} />}
              </div>
            </section>
          );
        })}
      </div>
      {many && !wanted && !all && (
        <div className="mh-acts">
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              rows.current?.focus();
              setAll(true);
            }}
          >
            Show all {camps.length} camps
          </button>
        </div>
      )}
    </section>
  );
}
