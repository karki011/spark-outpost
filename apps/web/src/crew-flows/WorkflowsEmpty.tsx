import { CrewEmpty } from '../sparks-page/CrewEmpty.tsx';
import { BuilderButton } from '../sparks-page/builder-button.tsx';
import { PlusIcon } from '../ui/icons.tsx';
import type { CrewSpark } from './spark-lookup.ts';
import { StagePreview } from './StagePreview.tsx';
import { stagePreview } from './workflow-model.ts';
import type { WorkflowSuggestion } from './workflow-suggestions.ts';

interface WorkflowsEmptyProps {
  sparkCount: number;
  suggestions: readonly WorkflowSuggestion[];
  sparkById: ReadonlyMap<string, CrewSpark>;
  onNew: () => void;
  onUse: (suggestion: WorkflowSuggestion) => void;
}

export function WorkflowsEmpty({
  sparkCount,
  suggestions,
  sparkById,
  onNew,
  onUse,
}: WorkflowsEmptyProps) {
  return (
    <CrewEmpty
      title="No workflows yet"
      lede="A workflow runs your Sparks together or in order. Try it on a throw-away copy before it runs for real."
      after={<Suggestions suggestions={suggestions} sparkById={sparkById} onUse={onUse} />}
    >
      {sparkCount === 0 ? (
        <p className="wf-hint">Add a Spark on the Crew tab first.</p>
      ) : (
        <button type="button" className="btn primary sm" onClick={onNew}>
          <PlusIcon />
          New workflow
        </button>
      )}
      <BuilderButton />
    </CrewEmpty>
  );
}

function Suggestions({
  suggestions,
  sparkById,
  onUse,
}: Pick<WorkflowsEmptyProps, 'suggestions' | 'sparkById' | 'onUse'>) {
  if (suggestions.length === 0) return null;
  return (
    <div className="crew-empty-starters">
      <h3>Starters</h3>
      <ul aria-label="Suggested workflows">
        {suggestions.map((suggestion) => (
          <li key={suggestion.id} className="wf-starter">
            <div className="wf-starter-main">
              <b>{suggestion.name}</b>
              <small>{suggestion.detail}</small>
              <StagePreview stages={stagePreview(suggestion.steps)} sparks={sparkById} />
            </div>
            <button
              type="button"
              className="btn line sm"
              aria-label={`Use ${suggestion.name}`}
              onClick={() => onUse(suggestion)}
            >
              Use this
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
