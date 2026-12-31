import { SettingsGroup } from '../SettingsGroup.tsx';
import { useId } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AssistantSettings,
  AssistantSettingsView,
  ProviderSetup,
  SetupState,
} from '@spark-outpost/contracts';
import { createAssistantApi, assistantKeys } from '../../api/assistant.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { keepSettingsReply } from '../../api/assistant-cache.ts';
import { CAPABILITIES_STALE_MS, capabilitiesQuery, useApi } from '../../api/client.ts';
import { effortOptions, modelChoices } from '../../providers/ProviderDefaults.tsx';
import { ChoicePicker, type PickerChoice } from '../../ui/ChoicePicker.tsx';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { SettingRow } from '../SettingRow.tsx';
import { AssistantIdentityRow, IDENTITY_ROWS } from './AssistantIdentityRow.tsx';
import { AssistantSessionRow, SESSION_LABEL } from './AssistantSessionRow.tsx';
import { effortHint, modelHint } from './assistant-hints.ts';
import './assistant.css';

const PROVIDER = 'Provider';
const MODEL = 'Model';
const EFFORT = 'Effort';
const ACTS = 'When Ask Spark acts';

export const ASSISTANT_ROWS = [...IDENTITY_ROWS, PROVIDER, MODEL, EFFORT, ACTS, SESSION_LABEL];

const ACTS_CHOICES: PickerChoice[] = [
  { id: 'manual', label: 'Manual (recommended)' },
  { id: 'act', label: 'Act' },
];

const ACTS_HINTS: Record<AssistantSettings['acts'], string> = {
  manual: 'Each action shows a card in the Ask panel with Do it and Don’t.',
  act: 'Ask Spark does what you ask at once. Hold-to-confirm cards still stay with you.',
};

const EFFORT_HIDDEN = [EFFORT];

const SAME_PROVIDER = 'same';
const FAST = 'fast';
const SAME_MODEL = 'default';
const DEFAULT_EFFORT = 'default';

const BUSY_POLL_MS = 2_000;

const DOC = { page: 'settings', heading: 'spark-assistant' } as const;

interface SparkAssistantSectionProps {
  setup: SetupState;
  onOpenChat: (conversationId: string) => void;
}

function useAssistantSave() {
  const assistantApi = usePlaceApi(createAssistantApi);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: assistantApi.save,
    onSuccess: (view) => keepSettingsReply(queryClient, view),
  });
}

function connectedProviders(setup: SetupState): ProviderSetup[] {
  return setup.providers.filter((provider) => provider.connection !== null);
}

export function SparkAssistantSection({ setup, onOpenChat }: SparkAssistantSectionProps) {
  const assistantApi = usePlaceApi(createAssistantApi);
  const view = useQuery({
    queryKey: assistantKeys.settings,
    queryFn: assistantApi.settings,
    refetchInterval: (query) => (query.state.data?.busy ? BUSY_POLL_MS : false),
  });
  return (
    <>
      <QueryWait query={view} what="the Spark assistant settings">
        <Skeleton label="Loading the Spark assistant settings" rows={3} />
      </QueryWait>
      {view.data && <AssistantRows view={view.data} setup={setup} onOpenChat={onOpenChat} />}
    </>
  );
}

interface AssistantRowsProps {
  view: AssistantSettingsView;
  setup: SetupState;
  onOpenChat: (conversationId: string) => void;
}

function AssistantRows({ view, setup, onOpenChat }: AssistantRowsProps) {
  const api = useApi();
  const save = useAssistantSave();
  const providerHintId = useId();
  const modelHintId = useId();
  const effortHintId = useId();
  const actsHintId = useId();
  const settings = save.isPending && save.variables ? save.variables : view.settings;
  const connected = connectedProviders(setup);
  const providerId = view.runsOn?.provider ?? settings.provider ?? connected[0]?.id ?? null;
  const provider = connected.find((entry) => entry.id === providerId) ?? null;
  const capabilities = useQuery({
    ...capabilitiesQuery(providerId ?? 'claude', api),
    staleTime: CAPABILITIES_STALE_MS,
    enabled: providerId !== null,
  });
  const update = (change: Partial<AssistantSettings>) => save.mutate({ ...settings, ...change });

  const providerChoices: PickerChoice[] = [
    { id: SAME_PROVIDER, label: 'Same as default chat provider' },
    ...connected.map((entry) => ({ id: entry.id, label: entry.name })),
  ];
  const models =
    provider?.connection && capabilities.data
      ? modelChoices(provider.connection, capabilities.data)
      : [];
  const modelValue =
    settings.modelChoice === 'pick' ? (settings.model ?? '') : settings.modelChoice;
  const efforts = provider
    ? effortOptions(
        provider,
        capabilities.data,
        settings.modelChoice === 'pick' ? settings.model : null,
      )
    : [];
  const fastEffort = view.runsOn?.fastEffort ?? null;
  const defaultEffortLabel =
    settings.modelChoice === 'fast' && fastEffort
      ? `Fast default (${efforts.find((entry) => entry.id === fastEffort)?.label ?? fastEffort})`
      : 'Chat default';

  return (
    <>
      <AssistantIdentityRow identity={view.identity} />
      <SettingsGroup title="Advanced assistant settings">
        <SettingRow
          label={PROVIDER}
          hint="Used by Ask Spark and Pilot. Ask Spark keeps its read-only mode."
          hintId={providerHintId}
          doc={DOC}
        >
          <ChoicePicker
            label="Ask Spark provider"
            describedBy={providerHintId}
            choices={providerChoices}
            value={settings.provider ?? SAME_PROVIDER}
            onChange={(id) =>
              update({
                provider: id === SAME_PROVIDER ? null : (id as AssistantSettings['provider']),
                ...(settings.modelChoice === 'pick' ? { modelChoice: 'fast', model: null } : {}),
              })
            }
          />
        </SettingRow>
        <SettingRow
          label={MODEL}
          standsFor={efforts.length > 0 ? undefined : EFFORT_HIDDEN}
          inline={Boolean(save.error)}
          hint={save.error?.message ?? modelHint(view, provider?.name ?? 'This provider')}
          hintId={modelHintId}
        >
          <ChoicePicker
            label="Ask Spark model"
            describedBy={modelHintId}
            choices={[
              { id: FAST, label: 'Fast (recommended)' },
              { id: SAME_MODEL, label: 'Same as default chat model' },
              ...models,
            ]}
            value={modelValue}
            onChange={(id) =>
              update(
                id === FAST || id === SAME_MODEL
                  ? { modelChoice: id, model: null }
                  : { modelChoice: 'pick', model: id },
              )
            }
          />
        </SettingRow>
        {efforts.length > 0 && (
          <SettingRow label={EFFORT} hint={effortHint(view)} hintId={effortHintId}>
            <ChoicePicker
              label="Ask Spark effort"
              describedBy={effortHintId}
              choices={[
                { id: DEFAULT_EFFORT, label: defaultEffortLabel },
                ...efforts.map((entry) => ({ id: entry.id, label: entry.label })),
              ]}
              value={settings.effort ?? DEFAULT_EFFORT}
              onChange={(id) => update({ effort: id === DEFAULT_EFFORT ? null : id })}
            />
          </SettingRow>
        )}
        <SettingRow label={ACTS} hint={ACTS_HINTS[settings.acts]} hintId={actsHintId}>
          <ChoicePicker
            label="When Ask Spark acts"
            describedBy={actsHintId}
            choices={ACTS_CHOICES}
            value={settings.acts}
            onChange={(id) => update({ acts: id as AssistantSettings['acts'] })}
          />
        </SettingRow>
        <AssistantSessionRow view={view} onOpenChat={onOpenChat} />
      </SettingsGroup>
    </>
  );
}
