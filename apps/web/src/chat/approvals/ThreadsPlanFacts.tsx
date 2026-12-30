import './threads-plan.css';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  threadPlacement,
  type PlannedThread,
  type SparkAction,
  type SparkActionEdits,
  type StartThreadsAction,
  type ThreadEdit,
} from '@spark-outpost/contracts';
import { CAPABILITIES_STALE_MS, capabilitiesQuery, useApi } from '../../api/client.ts';
import { modelName } from '../../tasks/model-names.ts';
import { ChoicePicker, type PickerChoice } from '../../ui/ChoicePicker.tsx';
import { selectableEfforts, shortLabel, visibleModels } from '../composer/model-options.ts';

type Patch = Pick<ThreadEdit, 'model' | 'effort'>;

export interface ThreadsPlanDraft {
  editing: boolean;
  edits: readonly ThreadEdit[];
  toggleEditing: () => void;
  change: (id: string, patch: Patch) => void;
}

export function useThreadsPlanDraft(): ThreadsPlanDraft {
  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState<readonly ThreadEdit[]>([]);
  return {
    editing,
    edits,
    toggleEditing: () => setEditing((current) => !current),
    change: (id, patch) =>
      setEdits((current) => {
        const before = current.find((edit) => edit.id === id) ?? { id };
        return [...current.filter((edit) => edit.id !== id), { ...before, ...patch }];
      }),
  };
}

function changed(piece: PlannedThread, edit: ThreadEdit): ThreadEdit | null {
  const model = edit.model !== undefined && edit.model !== piece.model;
  const effort = edit.effort !== undefined && edit.effort !== piece.effort;
  if (!model && !effort) return null;
  return {
    id: edit.id,
    ...(model ? { model: edit.model } : {}),
    ...(effort ? { effort: edit.effort } : {}),
  };
}

export function threadsPlanEdits(
  action: SparkAction,
  edits: readonly ThreadEdit[],
): Pick<SparkActionEdits, 'threads'> {
  if (action.action !== 'start_threads') return {};
  const threads = action.pieces.flatMap((piece) => {
    const edit = edits.find((candidate) => candidate.id === piece.conversationId);
    const kept = edit ? changed(piece, edit) : null;
    return kept ? [kept] : [];
  });
  return threads.length > 0 ? { threads } : {};
}

function withCurrent(choices: PickerChoice[], current: string | null, label: string) {
  if (current === null || choices.some((choice) => choice.id === current)) return choices;
  return [...choices, { id: current, label }];
}

interface PieceProps {
  piece: PlannedThread;
  edit: ThreadEdit | undefined;
  disabled: boolean;
  onChange: (patch: Patch) => void;
}

function settingsOf(piece: PlannedThread, model: string): string {
  if (piece.sameAsParent) return 'Same as this chat';
  return [piece.agentName, model, piece.effort && `${piece.effort} effort`]
    .filter(Boolean)
    .join(' · ');
}

function PiecePickers({ piece, edit, disabled, onChange }: PieceProps) {
  const api = useApi();
  const capabilities = useQuery({
    ...capabilitiesQuery(piece.provider, api),
    staleTime: CAPABILITIES_STALE_MS,
  });
  const model = edit?.model === undefined ? piece.model : edit.model;
  const effort = edit?.effort === undefined ? piece.effort : edit.effort;
  const options = capabilities.data?.models ?? [];
  const models = withCurrent(
    visibleModels(options, model, false, new Date()).map((option) => ({
      id: option.id,
      label: shortLabel(option.label),
    })),
    model,
    modelName(options, model),
  );
  const efforts = withCurrent(
    selectableEfforts(capabilities.data, model).map((option) => ({
      id: option.id,
      label: option.label,
    })),
    effort,
    effort ?? '',
  );
  return (
    <fieldset className="scplan-pick" disabled={disabled}>
      <legend className="sr-only">Model and effort for {piece.title}</legend>
      <ChoicePicker
        label={`Model for ${piece.title}`}
        choices={models}
        value={model ?? ''}
        placeholder="Default model"
        showNote={false}
        onChange={(id) => onChange({ model: id })}
      />
      {efforts.length > 0 && (
        <ChoicePicker
          label={`Effort for ${piece.title}`}
          choices={efforts}
          value={effort ?? ''}
          placeholder="Default effort"
          showNote={false}
          onChange={(id) => onChange({ effort: id })}
        />
      )}
    </fieldset>
  );
}

function PieceSettings({ piece, edit }: Pick<PieceProps, 'piece' | 'edit'>) {
  const api = useApi();
  const capabilities = useQuery({
    ...capabilitiesQuery(piece.provider, api),
    staleTime: CAPABILITIES_STALE_MS,
  });
  const kept = edit ? changed(piece, edit) : null;
  const shown: PlannedThread = kept
    ? {
        ...piece,
        model: kept.model === undefined ? piece.model : kept.model,
        effort: kept.effort === undefined ? piece.effort : kept.effort,
        sameAsParent: false,
      }
    : piece;
  const model = modelName(capabilities.data?.models ?? [], shown.model);
  return <span className="scplan-set">{settingsOf(shown, model)}</span>;
}

interface ThreadsPlanFactsProps {
  action: StartThreadsAction;
  plan: ThreadsPlanDraft;
  disabled: boolean;
}

export function ThreadsPlanFacts({ action, plan, disabled }: ThreadsPlanFactsProps) {
  const [tasksShown, setTasksShown] = useState(false);
  return (
    <div className="scplan">
      <ol className="scplan-list" aria-label="Threads to start">
        {action.pieces.map((piece, index) => {
          const edit = plan.edits.find((candidate) => candidate.id === piece.conversationId);
          return (
            <li key={piece.conversationId}>
              <span className="scplan-n" aria-hidden="true">
                {index + 1}
              </span>
              <div className="scplan-main">
                <b>{piece.title}</b>
                <small>
                  {piece.project.name} · {threadPlacement(piece, action.pieces)}
                </small>
                {tasksShown && <p className="scplan-task">{piece.task}</p>}
              </div>
              {plan.editing ? (
                <PiecePickers
                  piece={piece}
                  edit={edit}
                  disabled={disabled}
                  onChange={(patch) => plan.change(piece.conversationId, patch)}
                />
              ) : (
                <PieceSettings piece={piece} edit={edit} />
              )}
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        className="scplan-tasks"
        aria-expanded={tasksShown}
        onClick={() => setTasksShown((shown) => !shown)}
      >
        {tasksShown ? 'Hide each task' : 'Show each task ›'}
      </button>
    </div>
  );
}

export function threadsByline(action: SparkAction, agent: string): string | null {
  if (action.action === 'settle_thread') return `${agent} wants to mark a thread done.`;
  if (action.action === 'stop_thread') return `${agent} wants to stop a thread’s turn.`;
  if (action.action !== 'start_threads') return null;
  if (action.leadProvider) return `${agent} will coordinate.`;
  const count = action.pieces.length;
  return `${agent} wants to split this work into ${count === 1 ? 'a thread' : `${count} threads`}.`;
}

export function threadsNote(action: SparkAction): string | null {
  if (action.action === 'settle_thread') {
    return 'Nothing changes until you confirm. The thread then sends no more reports. Its branch and pull request stay as they are, and you can reopen it.';
  }
  if (action.action === 'stop_thread') {
    return 'Nothing is stopped until you confirm. The thread keeps its work and can go on later.';
  }
  if (action.action !== 'start_threads') return null;
  if (action.leadProvider)
    return 'Each thread gets its own branch, worktree and PR. The lead wrote these tasks. Your permission limits still apply.';
  return 'Nothing is created until you start it. Edit changes a piece’s model and effort. Each thread gets its own worktree, branch and pull request, runs in a mode no higher than this chat’s, and its task is the agent’s text, not yours.';
}
