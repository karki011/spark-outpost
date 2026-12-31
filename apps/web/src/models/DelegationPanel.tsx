import { useId, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DELEGATION_TIER_LABELS,
  DELEGATION_TIER_USES,
  type DelegationSlot,
  type DelegationTierUpdate,
  type ModelCardsResponse,
  type ProviderCardsView,
} from '@spark-outpost/contracts';
import { createModelCardsApi, modelCardsKey } from '../api/model-cards.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { hostWords } from '../desktop/host-words.ts';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import {
  resetUpdates,
  slotChoices,
  slotText,
  slotValue,
  updateFor,
  withUpdates,
} from './delegation.ts';
import './delegation.css';

const LEDE =
  'Automatic selection uses these tiers for delegated work. Spark threads can compare connected Claude and Codex models by task, past results and reported usage. Ask for a specific model to override a choice.';
const NO_CHOICE =
  'This agent can’t choose a model for delegated work, so workers run on the chat’s model.';

function useSaveTiers(view: ProviderCardsView) {
  const modelCardsApi = usePlaceApi(createModelCardsApi);
  const queryClient = useQueryClient();
  const provider = view.provider.provider;
  return useMutation({
    mutationFn: async (updates: readonly DelegationTierUpdate[]) => {
      let latest: ModelCardsResponse | null = null;
      for (const update of updates) {
        latest = await modelCardsApi.setDelegationTier(provider, update);
        queryClient.setQueryData(modelCardsKey, latest);
      }
      return latest;
    },
  });
}

interface SlotProps {
  slot: DelegationSlot;
  view: ProviderCardsView;
  editable: boolean;
  onChange: (update: DelegationTierUpdate) => void;
}

function Slot({ slot, view, editable, onChange }: SlotProps) {
  const useLineId = useId();
  const name = DELEGATION_TIER_LABELS[slot.tier];
  const { options } = view.delegation;
  return (
    <div className="mc-slot" data-tier={slot.tier}>
      <span className="mc-slot-name">{name}</span>
      <span id={useLineId} className="mc-slot-use">
        {DELEGATION_TIER_USES[slot.tier]}
      </span>
      {editable ? (
        <ChoicePicker
          label={`${name} model`}
          describedBy={useLineId}
          choices={slotChoices(slot, options)}
          value={slotValue(slot)}
          onChange={(value) => onChange(updateFor(slot.tier, value))}
        />
      ) : (
        <span className="mc-slot-value">{slotText(slot, options)}</span>
      )}
    </div>
  );
}

export function DelegationPanel({ view }: { view: ProviderCardsView }) {
  const headingId = useId();
  const slotsRef = useRef<HTMLDivElement>(null);
  const { remote } = usePaneRemote();
  const save = useSaveTiers(view);
  const delegation = save.isPending
    ? withUpdates(view.delegation, save.variables)
    : view.delegation;
  const reset = resetUpdates(delegation);
  const resetAll = () => {
    slotsRef.current?.querySelector<HTMLButtonElement>('.field-button')?.focus();
    save.mutate(reset);
  };
  return (
    <div className="mc-deleg" role="group" aria-labelledby={headingId}>
      <div className="mc-deleg-head">
        <h5 id={headingId}>Delegated work</h5>
        {!remote && reset.length > 0 && (
          <button type="button" className="btn xs ghost" onClick={resetAll}>
            Reset to suggested
          </button>
        )}
      </div>
      <p className="mc-deleg-lede">{LEDE}</p>
      {delegation.options.length === 0 ? (
        <p className="mc-deleg-none">
          {view.connected
            ? NO_CHOICE
            : `Connect ${view.provider.label} to choose models for delegated work.`}
        </p>
      ) : (
        <div ref={slotsRef} className="mc-slots">
          {delegation.slots.map((slot) => (
            <Slot
              key={slot.tier}
              slot={slot}
              view={view}
              editable={!remote}
              onChange={(update) => save.mutate([update])}
            />
          ))}
        </div>
      )}
      {remote && delegation.options.length > 0 && (
        <p className="set-hint">Change these on your {hostWords().computer}.</p>
      )}
      {save.isError && (
        <p className="set-hint mc-deleg-error" role="alert">
          {save.error.message}
        </p>
      )}
    </div>
  );
}
