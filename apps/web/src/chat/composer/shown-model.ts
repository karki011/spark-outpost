import {
  shownModelName,
  type ChatSettings,
  type ModelOption,
  type ProviderCapabilities,
  type Run,
} from '@spark-outpost/contracts';
import { modelName } from '../../tasks/model-names.ts';
import { AGENT_DEFAULT } from './model-options.ts';

function lastTurnWith(pin: string, provider: string | null, runs: readonly Run[]): Run | null {
  const ran = runs.findLast(
    (run) =>
      !run.parentRunId &&
      run.provider === provider &&
      (run.model === pin || run.modelSwitch?.from.id === pin),
  );
  return ran ?? null;
}

export function unlistedPinName(
  settings: Pick<ChatSettings, 'provider' | 'model'>,
  capabilities: Pick<ProviderCapabilities, 'models'> | undefined,
  runs: readonly Run[],
): string | null {
  const pin = settings.model;
  if (!pin || !capabilities || capabilities.models.some((model) => model.id === pin)) return null;
  const ran = lastTurnWith(pin, settings.provider, runs);
  return modelName(capabilities.models, ran?.usedModel ?? ran?.model ?? pin);
}

export const AGENT_DEFAULT_NAME = 'Default';

export function onAgentDefaultName(ranName: string | null): string {
  return ranName ? `${AGENT_DEFAULT_NAME} · ${ranName}` : AGENT_DEFAULT_NAME;
}

function ranOnDefault(run: Run, provider: string | null): boolean {
  return (
    !run.parentRunId &&
    run.provider === provider &&
    (run.model === null || run.model === AGENT_DEFAULT) &&
    Boolean(run.usedModel) &&
    run.usedModel !== AGENT_DEFAULT
  );
}

export function pickedModelName(
  option: Pick<ModelOption, 'id' | 'label' | 'description'>,
  settings: Pick<ChatSettings, 'provider'>,
  capabilities: Pick<ProviderCapabilities, 'models'> | undefined,
  runs: readonly Run[],
): string {
  if (option.id !== AGENT_DEFAULT) return shownModelName(option);
  const ran = runs.findLast((run) => ranOnDefault(run, settings.provider));
  return onAgentDefaultName(
    ran?.usedModel ? modelName(capabilities?.models ?? [], ran.usedModel) : null,
  );
}
