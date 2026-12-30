import { useEffect, useId, useRef, type FormEvent, type KeyboardEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { CampMemoryLine, CampSection } from '@spark-outpost/contracts';
import { createCampMemoryApi } from '../../api/camp-memory.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { useKeptDraft } from '../use-kept-draft.ts';
import { editProblem } from './briefing-words.ts';
import { SectionPicker } from './SectionPicker.tsx';
import { useKeepBriefing } from './use-camp-briefing.ts';

export interface LineDraft {
  text: string;
  section: CampSection;
  revision: number;
  saveId: string | null;
  problem: string | null;
  conflicted: boolean;
}

export const lineDraftKey = (lineId: string) => `camp-memory-line:${lineId}`;

export function draftOf(line: CampMemoryLine): LineDraft {
  const { text, section, revision } = line;
  return { text, section, revision, saveId: null, problem: null, conflicted: false };
}

interface LineEditorProps {
  campId: string;
  lineId: string;
  maxLength: number;
  onSaved: () => void;
  onCancel: () => void;
}

export function LineEditor({ campId, lineId, maxLength, onSaved, onCancel }: LineEditorProps) {
  const fieldId = useId();
  const problemId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [draft, keepDraft] = useKeptDraft<LineDraft>(lineDraftKey(lineId));
  const keepView = useKeepBriefing(campId);
  const campMemoryApi = usePlaceApi(createCampMemoryApi);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);

  const save = useMutation({
    mutationFn: ({ text, section, revision }: LineDraft) =>
      campMemoryApi.edit(campId, lineId, { text, section, revision }),
    onSuccess: (answer, sent) => {
      keepView(answer.view);
      const conflicted = answer.outcome === 'conflict';
      const newer = answer.view.lines.find((entry) => entry.id === lineId);
      const revision = conflicted ? newer?.revision : answer.revision;
      let closed = false;
      keepDraft((now) => {
        if (now?.saveId !== sent.saveId) return now;
        closed =
          answer.outcome === 'saved' && now.text === sent.text && now.section === sent.section;
        if (closed) return null;
        const problem = editProblem(answer, lineId);
        return { ...now, revision: revision ?? now.revision, problem, conflicted };
      });
      if (closed) onSaved();
    },
    onError: (error, sent) =>
      keepDraft((now) =>
        now?.saveId === sent.saveId ? { ...now, problem: error.message, conflicted: false } : now,
      ),
  });
  if (!draft) return null;

  const change = (next: Partial<LineDraft>) =>
    keepDraft((now) => now && { ...now, ...next, problem: now.conflicted ? now.problem : null });
  const submit = (event: FormEvent | KeyboardEvent) => {
    event.preventDefault();
    if (save.isPending) return;
    const sent = { ...draft, saveId: crypto.randomUUID() };
    keepDraft(() => sent);
    save.mutate(sent);
  };
  const length = draft.text.trim().length;
  return (
    <form
      className="cb-edit"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        if (event.nativeEvent.isComposing) return;
        event.stopPropagation();
        onCancel();
      }}
    >
      <label className="sr-only" htmlFor={fieldId}>
        Edit this sentence
      </label>
      <textarea
        ref={field}
        id={fieldId}
        className="cb-field"
        rows={1}
        value={draft.text}
        aria-invalid={draft.problem !== null}
        aria-describedby={draft.problem ? problemId : undefined}
        onChange={(event) => change({ text: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) submit(event);
        }}
      />
      <div className="cb-edit-foot">
        <SectionPicker
          label="Part of the briefing"
          value={draft.section}
          onChange={(section) => change({ section })}
        />
        <span className="cb-count" data-over={length > maxLength || undefined}>
          {length} of {maxLength}
        </span>
        <button type="button" className="btn sm" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn primary sm" disabled={save.isPending}>
          Save
        </button>
      </div>
      {draft.problem && (
        <p id={problemId} className="cb-problem" role="alert">
          {draft.problem}
        </p>
      )}
    </form>
  );
}
