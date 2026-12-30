import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ADDED_MODEL_NOTE_MAX,
  type AddedModelUpdate,
  type ModelTier,
  type ProviderId,
} from '@spark-outpost/contracts';
import { createModelCardsApi, modelCardsKey } from '../api/model-cards.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { ModalFrame } from '../ui/ModalFrame.tsx';
import { RadioRow } from '../ui/RadioRow.tsx';
import { nextSize, noteCount, SIZE_CHOICES, SIZE_PROBLEM } from './added-models.ts';
import './added-models.css';

export function useSaveAddedModel(provider: ProviderId, onSaved: () => void) {
  const modelCardsApi = usePlaceApi(createModelCardsApi);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (update: AddedModelUpdate) => modelCardsApi.setAddedModel(provider, update),
    onSuccess: (cards) => {
      onSaved();
      queryClient.setQueryData(modelCardsKey, cards);
    },
  });
}

interface AddModelDialogProps {
  provider: ProviderId;
  model: { id: string; label: string };
  current: { tier: ModelTier; note: string } | null;
  onSaved: () => void;
  onClose: () => void;
}

const STEPS: Record<string, 1 | -1> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

export function AddModelDialog({
  provider,
  model,
  current,
  onSaved,
  onClose,
}: AddModelDialogProps) {
  const ids = useId();
  const sizesRef = useRef<HTMLDivElement>(null);
  const [tier, setTier] = useState<ModelTier | null>(current?.tier ?? null);
  const [note, setNote] = useState(current?.note ?? '');
  const [tried, setTried] = useState(false);
  const save = useSaveAddedModel(provider, onSaved);
  const focusSize = (selector: string) =>
    sizesRef.current?.querySelector<HTMLElement>(selector)?.focus();
  useEffect(() => {
    const sizes = sizesRef.current;
    const first =
      sizes?.querySelector<HTMLElement>('[aria-checked="true"]') ??
      sizes?.querySelector<HTMLElement>('[role="radio"]');
    first?.focus();
  }, []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (tier === null) {
      focusSize('[role="radio"]');
      return;
    }
    if (!save.isPending) save.mutate({ model: model.id, tier, note: note.trim() });
  };
  const stepSize = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const next = nextSize(tier, step);
    setTier(next);
    focusSize(`[data-size="${next}"] [role="radio"]`);
  };
  const problem = tried && tier === null ? SIZE_PROBLEM : null;
  const count = noteCount(note);
  const formId = `${ids}-form`;
  const verb = current ? 'Change' : 'Add';
  return (
    <ModalFrame
      className="mc-add"
      labelledBy={`${ids}-title`}
      busy={save.isPending}
      failure={save.error?.message ?? null}
      footClassName="mc-add-foot"
      foot={
        <>
          <button type="button" className="btn line sm" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn primary sm" disabled={save.isPending}>
            {current ? 'Save' : 'Add'}
          </button>
        </>
      }
      onClose={onClose}
    >
      <h2 id={`${ids}-title`}>
        {verb} {model.label}
      </h2>
      <form id={formId} className="mc-add-form" noValidate onSubmit={submit}>
        <div>
          <p id={`${ids}-size`} className="mc-add-label">
            Size
          </p>
          <div
            ref={sizesRef}
            className="rlist"
            role="radiogroup"
            aria-labelledby={`${ids}-size`}
            aria-describedby={problem ? `${ids}-size-problem` : undefined}
            aria-required="true"
            aria-invalid={problem !== null}
            onKeyDown={stepSize}
          >
            {SIZE_CHOICES.map((choice) => (
              <div key={choice.tier} data-size={choice.tier}>
                <RadioRow
                  id={`${ids}-${choice.tier}`}
                  label={choice.label}
                  hint={choice.hint}
                  checked={choice.tier === tier}
                  onSelect={() => setTier(choice.tier)}
                />
              </div>
            ))}
          </div>
          {problem && (
            <p id={`${ids}-size-problem`} className="mc-add-problem">
              {problem}
            </p>
          )}
        </div>
        <div>
          <label htmlFor={`${ids}-note`} className="mc-add-label">
            Note <span className="mc-add-optional">(optional)</span>
          </label>
          <input
            id={`${ids}-note`}
            className="inp"
            autoComplete="off"
            value={note}
            maxLength={ADDED_MODEL_NOTE_MAX}
            aria-describedby={count ? `${ids}-note-count` : undefined}
            onChange={(event) => setNote(event.target.value)}
          />
          {count && (
            <p id={`${ids}-note-count`} className="mc-add-hint">
              {count}
            </p>
          )}
        </div>
      </form>
    </ModalFrame>
  );
}
