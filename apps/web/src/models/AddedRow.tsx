import { useEffect, useId, useRef, useState } from 'react';
import {
  DELEGATION_TIER_LABELS,
  type AddedModelView,
  type DelegationTier,
  type ProviderId,
} from '@spark-outpost/contracts';
import { hostWords } from '../desktop/host-words.ts';
import { ChevronIcon, PenIcon } from '../ui/icons.tsx';
import { AddModelDialog, useSaveAddedModel } from './AddModelDialog.tsx';
import { ADDED_BY_YOU, NO_PRICE, noteLine, sizeLabel } from './added-models.ts';
import { ModelBlob } from './ModelBlob.tsx';

interface AddedRowProps {
  provider: ProviderId;
  model: AddedModelView;
  slots: readonly DelegationTier[];
  editable: boolean;
  focused: boolean;
  onFocused: () => void;
  onRemoved: () => void;
}

export function AddedRow({
  provider,
  model,
  slots,
  editable,
  focused,
  onFocused,
  onRemoved,
}: AddedRowProps) {
  const [open, setOpen] = useState(focused);
  const [editing, setEditing] = useState(false);
  const detailsId = useId();
  const changeRef = useRef<HTMLButtonElement>(null);
  const remove = useSaveAddedModel(provider, onRemoved);
  useEffect(() => {
    if (!focused) return;
    changeRef.current?.focus();
    onFocused();
  }, [focused, onFocused]);
  const closeDialog = () => {
    setEditing(false);
    changeRef.current?.focus();
  };
  return (
    <li className={open ? 'mc-row mc-added open' : 'mc-row mc-added'}>
      <button
        type="button"
        className="mc-model"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen((value) => !value)}
      >
        <ModelBlob provider={provider} tier={model.tier} />
        <span className="mc-label">
          <span className="mc-title">
            <span className="mc-name">{model.label}</span>
            <span className="mc-tags">
              <span className="mc-tag added">
                <PenIcon />
                {ADDED_BY_YOU}
              </span>
              {slots.map((tier) => (
                <span key={tier} className="mc-tag slot">
                  {DELEGATION_TIER_LABELS[tier]} work
                </span>
              ))}
            </span>
          </span>
          <span className="mc-purpose">{noteLine(model.note)}</span>
        </span>
        <span className="mc-price none">{NO_PRICE}</span>
        <ChevronIcon />
      </button>
      <div id={detailsId} hidden={!open}>
        <div className="mc-details">
          <dl className="mc-facts">
            <div>
              <dt>Size</dt>
              <dd>{sizeLabel(model.tier)}</dd>
            </div>
            <div>
              <dt>Note</dt>
              <dd>{model.note || 'None'}</dd>
            </div>
          </dl>
          {editable ? (
            <div className="mc-added-actions">
              <button
                ref={changeRef}
                type="button"
                className="btn sm line"
                aria-label={`Change ${model.label}`}
                onClick={() => setEditing(true)}
              >
                Change…
              </button>
              <button
                type="button"
                className="btn sm ghost"
                aria-label={`Remove ${model.label}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate({ model: model.id, tier: null, note: '' })}
              >
                Remove
              </button>
            </div>
          ) : (
            <p className="set-hint mc-added-hint">
              Change or remove it on your {hostWords().computer}.
            </p>
          )}
          {remove.isError && (
            <p className="set-hint mc-added-error" role="alert">
              {remove.error.message}
            </p>
          )}
        </div>
      </div>
      {editing && (
        <AddModelDialog
          provider={provider}
          model={model}
          current={model}
          onSaved={closeDialog}
          onClose={closeDialog}
        />
      )}
    </li>
  );
}
