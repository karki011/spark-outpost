import { useId, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { CampBriefing } from '@spark-outpost/contracts';
import { ApiError } from '../../api/client.ts';
import { createCampMemoryApi } from '../../api/camp-memory.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { countLabel } from '../../ui/count-label.ts';
import { WarnIcon } from '../../ui/icons.tsx';
import { useKeptDraft } from '../use-kept-draft.ts';
import { addProblem } from './briefing-words.ts';
import { CodeText } from './CodeText.tsx';
import { SectionPicker } from './SectionPicker.tsx';
import {
  EMPTY_DRAFT,
  canSplit,
  typedLines,
  withSplitLine,
  withoutLine,
  type AddDraft,
  type TypedLine,
} from './typed-lines.ts';
import { useKeepBriefing } from './use-camp-briefing.ts';

const COUNT = new Intl.NumberFormat('en-US');

interface Sent extends TypedLine {
  operationId: string;
}

const operationKey = ({ text, section }: TypedLine) => `${section}\n${text}`;

function isReused(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

function forgetOperation(draft: AddDraft, line: TypedLine): AddDraft {
  const operations = { ...draft.operations };
  delete operations[operationKey(line)];
  return { ...draft, operations };
}

export interface SavedLines {
  added: number;
  known: number;
}

interface BriefingAddProps {
  view: CampBriefing;
  fieldId: string;
  onSaved: (lines: SavedLines) => void;
}

export function BriefingAdd({ view, fieldId, onSaved }: BriefingAddProps) {
  const hintId = useId();
  const errorId = useId();
  const { campId, lineMaxLength } = view;
  const [kept, keepDraft] = useKeptDraft<AddDraft>(`camp-memory-add:${campId}`);
  const keepView = useKeepBriefing(campId);
  const campMemoryApi = usePlaceApi(createCampMemoryApi);
  const draft = kept ?? EMPTY_DRAFT;
  const lines = typedLines(draft);
  const ready = lines.filter((line) => !line.blocked);

  const add = useMutation({
    mutationFn: async (sent: readonly Sent[]) => {
      const saved: SavedLines = { added: 0, known: 0 };
      for (const line of sent) {
        const { operationId, section, text } = line;
        try {
          const answer = await campMemoryApi.add(campId, { operationId, section, text });
          keepView(answer.view);
          const problem = addProblem(answer);
          keepDraft((now) => {
            if (!now) return now;
            if (problem === null) return withoutLine(forgetOperation(now, line), line.key);
            const problems = { ...now.problems, [line.key]: problem };
            return forgetOperation({ ...now, problems }, line);
          });
          if (answer.result.outcome === 'added') saved.added += 1;
          if (answer.result.outcome === 'duplicate') saved.known += 1;
        } catch (error) {
          const words = error instanceof Error ? error.message : 'Something went wrong.';
          keepDraft((now) => {
            if (!now) return now;
            const next = { ...now, error: `Not saved. ${words}` };
            return isReused(error) ? forgetOperation(next, line) : next;
          });
          break;
        }
      }
      return saved;
    },
    onSuccess: (saved) => {
      if (saved.added + saved.known > 0) onSaved(saved);
    },
  });

  const submit = () => {
    if (ready.length === 0 || add.isPending) return;
    const sent = ready.map((line) => ({
      ...line,
      operationId: draft.operations[operationKey(line)] ?? crypto.randomUUID(),
    }));
    const operations = Object.fromEntries(
      sent.map((line) => [operationKey(line), line.operationId]),
    );
    keepDraft((now) => now && { ...now, problems: {}, error: null, operations });
    add.mutate(sent);
  };
  const type = (text: string) =>
    keepDraft((now) =>
      text === '' ? null : { ...(now ?? EMPTY_DRAFT), text, problems: {}, error: null },
    );
  const full = view.lines.length >= view.maxLines || view.usedChars >= view.maxChars;
  return (
    <form
      className="cb-add"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        submit();
      }}
    >
      <label className="sr-only" htmlFor={fieldId}>
        Add to this briefing
      </label>
      <textarea
        id={fieldId}
        className="cb-field"
        rows={2}
        value={draft.text}
        readOnly={add.isPending}
        placeholder="Add something every agent here should know"
        aria-describedby={draft.error ? `${hintId} ${errorId}` : hintId}
        onChange={(event) => type(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
          event.preventDefault();
          submit();
        }}
      />
      {lines.length > 0 && (
        <ul className="cb-typed" aria-label="What will be added">
          {lines.map((line) => (
            <li key={line.key}>
              <SectionPicker
                label={`Part for “${line.text.slice(0, 60)}”`}
                value={line.section}
                disabled={add.isPending}
                onChange={(section) =>
                  keepDraft(
                    (now) => now && { ...now, sections: { ...now.sections, [line.key]: section } },
                  )
                }
              />
              <p>
                <CodeText text={line.text} />
                {line.problem && (
                  <span className="cb-warn">
                    <WarnIcon />
                    <span>{line.problem}</span>
                  </span>
                )}
              </p>
              {line.tooLong && canSplit(line.text, lineMaxLength) && (
                <button
                  type="button"
                  className="btn line sm"
                  disabled={add.isPending}
                  onClick={() => keepDraft((now) => now && withSplitLine(now, line, lineMaxLength))}
                >
                  Split it
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {draft.error && (
        <p id={errorId} className="cb-problem" role="alert">
          {draft.error}
        </p>
      )}
      <div className="cb-add-foot">
        <p id={hintId} className="cb-meter">
          {full && (
            <b>
              <WarnIcon /> Full ·{' '}
            </b>
          )}
          {view.lines.length} of {view.maxLines} lines · {COUNT.format(view.usedChars)} of{' '}
          {COUNT.format(view.maxChars)} characters
        </p>
        <button
          type="submit"
          className="btn primary sm"
          disabled={ready.length === 0 || add.isPending}
        >
          {ready.length > 1 ? `Add ${countLabel(ready.length, 'line')}` : 'Add'}
        </button>
      </div>
    </form>
  );
}
