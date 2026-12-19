import { useEffect, useId, useRef, useState } from 'react';
import {
  DELEGATION_TIER_LABELS,
  type DelegationTier,
  type ModelCardView,
  type ProviderId,
} from '@spark-outpost/contracts';
import { BoltIcon, ChevronIcon, ClockIcon, TickIcon, WarnIcon } from '../ui/icons.tsx';
import { AddModelDialog } from './AddModelDialog.tsx';
import { ModelBlob } from './ModelBlob.tsx';
import { ModelDetails } from './ModelDetails.tsx';
import { blurbLine, retirementTag, rowPrice, staleNote } from './model-list.ts';

interface ModelRowProps {
  view: ModelCardView;
  slots: readonly DelegationTier[];
}

function Price({ view }: { view: ModelCardView }) {
  const price = rowPrice(view.card);
  if (!price) return <span className="mc-price none">No price listed</span>;
  return (
    <span className="mc-price">
      {price}
      <span className="sr-only"> per 1M tokens</span>
    </span>
  );
}

export function ModelRow({ view, slots }: ModelRowProps) {
  const { card } = view;
  const [open, setOpen] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (open) row.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  const detailsId = useId();
  const retirement = retirementTag(view);
  const stale = staleNote(view);
  return (
    <li ref={row} className={open ? 'mc-row open' : 'mc-row'}>
      <button
        type="button"
        className="mc-model"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen((value) => !value)}
      >
        <ModelBlob provider={card.provider} tier={card.tier} />
        <span className="mc-label">
          <span className="mc-title">
            <span className="mc-name">{card.label}</span>
            <span className="mc-tags">
              {view.isDefault && (
                <span className="mc-tag default">
                  <TickIcon />
                  default
                </span>
              )}
              {slots.map((tier) => (
                <span key={tier} className="mc-tag slot">
                  {DELEGATION_TIER_LABELS[tier]} work
                </span>
              ))}
              {!view.offered && <span className="mc-tag">not offered</span>}
              {view.fast && (
                <span className="mc-tag">
                  <BoltIcon />
                  Fast
                </span>
              )}
              {view.legacy && (
                <span className="mc-tag">
                  <ClockIcon />
                  {view.legacy}
                </span>
              )}
              {retirement && (
                <span className="mc-tag warn">
                  <WarnIcon />
                  {retirement}
                </span>
              )}
              {stale && (
                <span className="mc-tag warn">
                  <WarnIcon />
                  {stale.short}
                </span>
              )}
            </span>
          </span>
          <span className="mc-purpose">{blurbLine(card)}</span>
        </span>
        <Price view={view} />
        <ChevronIcon />
      </button>
      <div id={detailsId} hidden={!open}>
        <ModelDetails view={view} />
      </div>
    </li>
  );
}

interface UncardedRowProps {
  provider: ProviderId;
  model: { id: string; label: string };
  editable: boolean;
  focused: boolean;
  onFocused: () => void;
  onSaved: () => void;
}

export function UncardedRow({
  provider,
  model,
  editable,
  focused,
  onFocused,
  onSaved,
}: UncardedRowProps) {
  const [adding, setAdding] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!focused) return;
    addRef.current?.focus();
    onFocused();
  }, [focused, onFocused]);
  const cancel = () => {
    setAdding(false);
    addRef.current?.focus();
  };
  return (
    <li className="mc-row">
      <span className="mc-model plain">
        <span className="mc-blob" aria-hidden="true" />
        <span className="mc-label">
          <span className="mc-title">
            <span className="mc-name">{model.label}</span>
            <span className="mc-tags">
              <span className="mc-tag">No details yet</span>
            </span>
          </span>
        </span>
        {editable && (
          <button
            ref={addRef}
            type="button"
            className="btn xs line mc-add-btn"
            aria-label={`Add ${model.label}`}
            onClick={() => setAdding(true)}
          >
            Add
          </button>
        )}
      </span>
      {adding && (
        <AddModelDialog
          provider={provider}
          model={model}
          current={null}
          onSaved={onSaved}
          onClose={cancel}
        />
      )}
    </li>
  );
}
