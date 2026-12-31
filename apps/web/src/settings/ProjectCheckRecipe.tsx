import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CHECK_RECIPE_MAX, type Project } from '@spark-outpost/contracts';
import { projectKeys, createProjectsApi } from '../api/projects.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { SettingRow } from './SettingRow.tsx';
import './project-check-recipe.css';

export const CHECK_RECIPE_LABEL = 'How to check work';
const HINT =
  'Sent to the agent on every turn in this camp: how to start the app, the checks to run and what proof to show. Never put a password here; add a sign-in in this camp’s briefing (Memory).';

export function ProjectCheckRecipe({ project }: { project: Project }) {
  const projectsApi = usePlaceApi(createProjectsApi);
  const fieldId = useId();
  const hintId = useId();
  const queryClient = useQueryClient();
  const saved = project.checkRecipe ?? '';
  const [draft, setDraft] = useState({ text: saved, from: saved });
  const text = draft.text === draft.from ? saved : draft.text;
  const save = useMutation({
    mutationFn: (recipe: string) => projectsApi.updateSettings(project.id, { checkRecipe: recipe }),
    onSuccess: (updated) => {
      const stored = updated.checkRecipe ?? '';
      setDraft({ text: stored, from: stored });
      queryClient.setQueryData<Project[]>(projectKeys.all, (projects) =>
        projects?.map((candidate) => (candidate.id === updated.id ? updated : candidate)),
      );
    },
  });
  const changed = text.trim() !== saved;
  return (
    <div className="set-builders" role="group" aria-label={`Checks in ${project.name}`}>
      <SettingRow
        label={CHECK_RECIPE_LABEL}
        controlId={fieldId}
        doc={{ page: 'proof', heading: 'say-how-to-check-work-in-a-camp' }}
        inline={Boolean(save.error)}
        hint={save.error?.message ?? HINT}
        hintId={hintId}
      >
        <form
          className="set-check-recipe"
          onSubmit={(event) => {
            event.preventDefault();
            if (!save.isPending && changed) save.mutate(text);
          }}
        >
          <textarea
            id={fieldId}
            className="inp"
            rows={4}
            maxLength={CHECK_RECIPE_MAX}
            aria-describedby={hintId}
            disabled={save.isPending}
            value={text}
            placeholder="pnpm dev, then open http://localhost:5173/orders. Run pnpm test. Show a screenshot of the changed page."
            onChange={(event) => {
              save.reset();
              setDraft({ text: event.target.value, from: saved });
            }}
          />
          <button type="submit" className="btn line sm" disabled={!changed || save.isPending}>
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
          <small role="status">{save.isSuccess && !changed ? 'Saved' : ''}</small>
        </form>
      </SettingRow>
    </div>
  );
}
