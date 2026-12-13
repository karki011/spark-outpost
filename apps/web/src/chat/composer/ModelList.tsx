import { useState } from 'react';
import { isRetiring, type ProviderCapabilities } from '@spark-outpost/contracts';
import { ClockIcon, TickIcon } from '../../ui/icons.tsx';
import {
  availabilityTag,
  cleanDescription,
  optionLabel,
  retiringLabel,
  unusableChoice,
  visibleModels,
} from './model-options.ts';
import { UnusableModelNotice } from './UnusableModelNotice.tsx';
import { SwitchFace } from '../../ui/Switch.tsx';

interface ModelListProps {
  agentName: string;
  capabilities: ProviderCapabilities | undefined;
  loading: boolean;
  selected: string | null;
  onSelect: (model: string) => void;
}

export function ModelList({
  agentName,
  capabilities,
  loading,
  selected,
  onSelect,
}: ModelListProps) {
  const [showRetiring, setShowRetiring] = useState(false);
  const now = new Date();
  const models = capabilities?.models ?? [];
  const options = visibleModels(models, selected, showRetiring, now);
  const hasRetiring = models.some((model) => isRetiring(model, now));
  const unusable = unusableChoice(selected, capabilities);
  return (
    <>
      {unusable && <UnusableModelNotice issue={unusable} onSwitch={onSelect} />}
      <div role="radiogroup" aria-label={`${agentName} model`}>
        {models.length === 0 && (
          <p className="mempty">
            {loading ? `Asking ${agentName} for its models…` : 'No models reported yet.'}
          </p>
        )}
        {options.map((option) => {
          const description = cleanDescription(option);
          const retiring = retiringLabel(option, now);
          const access = availabilityTag(option, capabilities);
          return (
            <button
              key={option.id}
              type="button"
              className="mopt"
              role="radio"
              aria-checked={option.id === selected}
              onClick={() => onSelect(option.id)}
            >
              <span>
                <b>
                  {optionLabel(option, capabilities)}
                  {(option.legacy || retiring || access) && ' '}
                  {option.legacy && (
                    <span className="mtag mtag-icon">
                      <ClockIcon />
                      {option.legacy}
                    </span>
                  )}
                  {retiring && <span className="mtag">{retiring}</span>}
                  {retiring && access && ' '}
                  {access && <span className="mtag">{access}</span>}
                </b>
                {description && <small title={description}>{description}</small>}
              </span>
              <TickIcon />
            </button>
          );
        })}
      </div>
      {hasRetiring && (
        <button
          type="button"
          className="mretire"
          role="switch"
          aria-checked={showRetiring}
          onClick={() => setShowRetiring(!showRetiring)}
        >
          <SwitchFace checked={showRetiring} />
          Show retiring models
        </button>
      )}
    </>
  );
}
