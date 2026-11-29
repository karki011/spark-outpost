import { useCallback, useState } from 'react';
import type { ProviderCardsView } from '@spark-outpost/contracts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { AddedRow } from './AddedRow.tsx';
import { slotsByAddedModel, slotsByCard } from './delegation.ts';
import { ModelRow, UncardedRow } from './ModelRow.tsx';
import { listEntries, listModels, shownUncarded } from './model-list.ts';
import './model-list.css';
import './added-models.css';

const NO_SLOTS = [] as const;

interface RowFocus {
  id: string;
  control: 'add' | 'change';
}

interface UncardedProps {
  view: ProviderCardsView;
  editable: boolean;
  focus: RowFocus | null;
  onFocus: (focus: RowFocus | null) => void;
}

function Uncarded({ view, editable, focus, onFocus }: UncardedProps) {
  const [all, setAll] = useState(false);
  const shown = shownUncarded(view.uncardedModels, all);
  const hidden = view.uncardedModels.length - shown.length;
  const collapsible = shownUncarded(view.uncardedModels, false).length < view.uncardedModels.length;
  const clearFocus = useCallback(() => onFocus(null), [onFocus]);
  return (
    <div className="mc-group">
      <h5 className="mc-group-title">No card yet</h5>
      <ul className="mc-rows" aria-label={`${view.provider.label} models with no card yet`}>
        {shown.map((model) => (
          <UncardedRow
            key={model.id}
            provider={view.provider.provider}
            model={model}
            editable={editable}
            focused={focus?.control === 'add' && focus.id === model.id}
            onFocused={clearFocus}
            onSaved={() => onFocus({ id: model.id, control: 'change' })}
          />
        ))}
      </ul>
      {collapsible && (
        <button
          type="button"
          className="mc-show-more"
          aria-expanded={hidden === 0}
          onClick={() => setAll((current) => !current)}
        >
          {hidden > 0 ? `Show ${hidden} more` : 'Show fewer'}
        </button>
      )}
    </div>
  );
}

export function ModelList({ view }: { view: ProviderCardsView }) {
  const { remote } = useRemoteClient();
  const [focus, setFocus] = useState<RowFocus | null>(null);
  const clearFocus = useCallback(() => setFocus(null), []);
  const { offered, notOffered } = listModels(view.models);
  const entries = listEntries(offered, view.addedModels);
  const slots = slotsByCard(view);
  const addedSlots = slotsByAddedModel(view);
  const name = view.provider.label;
  return (
    <div className="mc-list">
      {entries.length > 0 && (
        <>
          <p className="mc-list-head" aria-hidden="true">
            <span>Model</span>
            <span>Price per 1M tokens</span>
          </p>
          <ul className="mc-rows" aria-label={`${name} models`}>
            {entries.map((entry) =>
              entry.kind === 'card' ? (
                <ModelRow
                  key={entry.view.card.id}
                  view={entry.view}
                  slots={slots.get(entry.view.card.id) ?? NO_SLOTS}
                />
              ) : (
                <AddedRow
                  key={`added-${entry.model.id}`}
                  provider={view.provider.provider}
                  model={entry.model}
                  slots={addedSlots.get(entry.model.id) ?? NO_SLOTS}
                  editable={!remote}
                  focused={focus?.control === 'change' && focus.id === entry.model.id}
                  onFocused={clearFocus}
                  onRemoved={() => setFocus({ id: entry.model.id, control: 'add' })}
                />
              ),
            )}
          </ul>
        </>
      )}
      {view.uncardedModels.length > 0 && (
        <Uncarded view={view} editable={!remote} focus={focus} onFocus={setFocus} />
      )}
      {notOffered.length > 0 && (
        <details className="mc-unoffered">
          <summary>Not offered ({notOffered.length})</summary>
          <ul className="mc-rows" aria-label={`${name} models not offered`}>
            {notOffered.map((model) => (
              <ModelRow key={model.card.id} view={model} slots={NO_SLOTS} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
