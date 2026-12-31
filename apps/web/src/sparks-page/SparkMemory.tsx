import './spark-memory.css';
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import type {
  AddSparkMemoryResponse,
  SparkMemoryView,
  TeammateView,
} from '@spark-outpost/contracts';
import { ApiError } from '../api/client.ts';
import { requestChat } from '../app/chat-request.ts';
import { LearnedLine } from '../memory/LearnedLine.tsx';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createMemoryApi } from '../memory/memory-api.ts';
import { openMemoryPage } from '../memory/memory-route.ts';
import { SECRET_LINE, lineProblemWords } from '../memory/memory-words.ts';
import { countLabel } from '../ui/count-label.ts';
import { WarnIcon } from '../ui/icons.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { useKeptDraft } from '../memory/use-kept-draft.ts';
import { SparkMemoryRow } from './SparkMemoryRow.tsx';
import { useKeepSparkMemory, useSparkMemory } from './use-spark-memory.ts';

const COUNT = new Intl.NumberFormat('en-US');

function addProblem(answer: AddSparkMemoryResponse, name: string): string | null {
  const { outcome, reason } = answer.result;
  if (outcome === 'added') return null;
  if (outcome === 'duplicate') return `${name} already remembers this.`;
  if (outcome === 'full') return `${name}’s memory is full. Remove or shorten a line first.`;
  if (outcome === 'secret') return SECRET_LINE;
  return lineProblemWords(reason);
}

function meterWords(view: SparkMemoryView): string {
  const lines = `${view.lines.length} of ${view.maxLines} lines`;
  return `${lines} · ${COUNT.format(view.usedChars)} of ${COUNT.format(view.maxChars)} characters`;
}

function isFull(view: SparkMemoryView): boolean {
  return view.lines.length >= view.maxLines || view.usedChars >= view.maxChars;
}

interface AddAttempt {
  text: string;
  operationId: string;
}

interface AddDraft {
  text: string;
  attempt: AddAttempt | null;
  problem: string | null;
}

function afterAttempt(
  now: AddDraft,
  sent: AddAttempt,
  problem: string | null,
  retry = false,
): AddDraft {
  if (now.attempt?.operationId !== sent.operationId) return now;
  return { text: now.text, attempt: retry ? now.attempt : null, problem };
}

type Focus = { kind: 'edit'; lineId: string } | { kind: 'add' };

export function SparkMemory({ spark }: { spark: TeammateView }) {
  const titleId = useId();
  const baseId = useId();
  const addId = `${baseId}-add`;
  const problemId = `${baseId}-problem`;
  const learnedId = `${baseId}-learned`;
  const editId = (lineId: string) => `${baseId}-edit-${lineId}`;
  const memoryApi = usePlaceApi(createMemoryApi);
  const memory = useSparkMemory(spark.id);
  const keep = useKeepSparkMemory(spark.id);
  const [draft, keepDraft] = useKeptDraft<AddDraft>(`spark-memory-add:${spark.id}`);
  const text = draft?.text ?? '';
  const [said, setSaid] = useState('');
  const [removeProblem, setRemoveProblem] = useState<string | null>(null);
  const problem = draft?.problem ?? removeProblem;
  const wanted = useRef<Focus | null>(null);
  const view = memory.data;

  useLayoutEffect(() => {
    const to = wanted.current;
    if (!to) return;
    wanted.current = null;
    const id = to.kind === 'add' ? `${baseId}-add` : `${baseId}-edit-${to.lineId}`;
    document.getElementById(id)?.focus();
  }, [view, baseId]);

  const add = useMutation({
    mutationFn: (sent: AddAttempt) => memoryApi.add(spark.id, sent.operationId, sent.text),
    onSuccess: (answer, sent) => {
      keep(answer.view);
      setRemoveProblem(null);
      const why = addProblem(answer, spark.name);
      keepDraft((now) =>
        now && (why || now.text !== sent.text) ? afterAttempt(now, sent, why) : null,
      );
      if (why) return;
      setSaid('Added');
      wanted.current = { kind: 'add' };
    },
    onError: (error, sent) => {
      const retry = !(error instanceof ApiError && error.status === 409);
      keepDraft((now) => now && afterAttempt(now, sent, error.message, retry));
    },
  });
  const showRemoveProblem = (why: string | null) => {
    keepDraft((now) => now && { ...now, problem: null });
    setRemoveProblem(why);
  };
  const remove = useMutation({
    mutationFn: (lineId: string) => memoryApi.remove(spark.id, lineId),
    onSuccess: (left, lineId) => {
      const index = view?.lines.findIndex((entry) => entry.id === lineId) ?? -1;
      const next = view?.lines[index + 1] ?? view?.lines[index - 1];
      keep(left);
      showRemoveProblem(null);
      setSaid('Removed');
      wanted.current = next ? { kind: 'edit', lineId: next.id } : { kind: 'add' };
    },
    onError: (error) => {
      showRemoveProblem(error.message);
      void memory.refetch();
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || add.isPending) return;
    const attempt =
      draft?.attempt?.text === text ? draft.attempt : { text, operationId: crypto.randomUUID() };
    keepDraft(() => ({ text, attempt, problem: draft?.problem ?? null }));
    add.mutate(attempt);
  };

  const full = view ? isFull(view) : false;
  const noRoom = view ? view.lines.length >= view.maxLines : false;
  return (
    <section className="spk-box spk-memory" aria-labelledby={titleId}>
      <div className="spk-box-h">
        <h2 id={titleId}>What {spark.name} remembers</h2>
        {view && (
          <span className="spk-box-meta spk-memory-meter">
            {full && (
              <b>
                <WarnIcon /> Full ·{' '}
              </b>
            )}
            {meterWords(view)}
          </span>
        )}
      </div>
      <p className="spk-hint">
        Sent to {spark.name} in every camp, after its instructions. Changes apply on its next turn.
        A line never approves or allows anything.
      </p>
      {view && view.suggestions > 0 && (
        <p className="spk-hint spk-memory-suggested">
          <span>
            {countLabel(view.suggestions, 'suggestion')} waiting for {spark.name}.
          </span>
          <button type="button" className="btn line xs" onClick={openMemoryPage}>
            Review in Memory
          </button>
        </p>
      )}
      {memory.isPending && <Skeleton label="Loading memory" rows={3} />}
      {memory.isError && !view && (
        <p className="spk-problem" role="alert">
          <WarnIcon /> Couldn’t load memory. {memory.error.message}{' '}
          <button type="button" className="btn line xs" onClick={() => void memory.refetch()}>
            Try again
          </button>
        </p>
      )}
      {view?.lines.length === 0 && (
        <p className="spk-hint">
          Nothing yet. Type “{spark.name}, remember …” in any chat, or add a line here.
        </p>
      )}
      {view && view.lines.length > 0 && (
        <ul className="spk-rows">
          {view.lines.map((line) => (
            <SparkMemoryRow
              key={line.id}
              sparkId={spark.id}
              sparkName={spark.name}
              line={line}
              editId={editId(line.id)}
              maxLength={view.lineMaxLength}
              removing={remove.isPending}
              onChanged={(answer) => {
                keep(answer.view);
                if (answer.outcome === 'saved') setSaid('Saved');
              }}
              onRemove={() => remove.mutate(line.id)}
            />
          ))}
        </ul>
      )}
      {view && (
        <form className="spk-memory-add" onSubmit={submit}>
          <label className="sr-only" htmlFor={addId}>
            Add a line for {spark.name}
          </label>
          <input
            id={addId}
            className="inp"
            value={text}
            disabled={noRoom}
            placeholder={`Something ${spark.name} should remember`}
            aria-invalid={problem !== null}
            aria-describedby={problem ? problemId : undefined}
            onChange={(event) => {
              const typed = event.target.value;
              keepDraft((now) => ({ text: typed, attempt: now?.attempt ?? null, problem: null }));
              setRemoveProblem(null);
            }}
          />
          <button type="submit" className="btn line sm" disabled={!text.trim() || add.isPending}>
            Add
          </button>
        </form>
      )}
      {noRoom && <p className="spk-hint">Remove a line to add another.</p>}
      {view && view.learned.length > 0 && (
        <section className="spk-memory-learned" aria-labelledby={learnedId}>
          <h3 id={learnedId} className="mh-sub">
            Learned automatically
          </h3>
          <ul className="mh-candidates">
            {view.learned.map((entry) => (
              <LearnedLine
                key={entry.id}
                entry={entry}
                sending={view.learning}
                onOpenChat={requestChat}
                onGone={(told) => {
                  setSaid(told);
                  wanted.current = { kind: 'add' };
                }}
              />
            ))}
          </ul>
        </section>
      )}
      {problem && (
        <p id={problemId} className="spk-problem" role="alert">
          {problem}
        </p>
      )}
      <p className="sr-only" role="status">
        {said}
      </p>
    </section>
  );
}
