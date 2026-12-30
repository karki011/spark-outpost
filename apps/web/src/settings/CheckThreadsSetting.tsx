import { useId } from 'react';
import { useQueries } from '@tanstack/react-query';
import type {
  Profile,
  ProviderCapabilities,
  ProviderSetup,
  ThreadReviewer,
} from '@spark-outpost/contracts';
import { capabilitiesQuery, useApi } from '../api/client.ts';
import { ChoicePicker, type PickerChoice } from '../ui/ChoicePicker.tsx';
import { ProfileSwitchSetting } from './ProfileSwitchSetting.tsx';
import { SettingRow } from './SettingRow.tsx';
import { useProfileSetting } from './use-profile-setting.ts';

export const CHECK_THREADS_LABEL = 'Check each thread';
export const THREAD_REVIEWER_LABEL = 'Reviewer for thread checks';

const AUTOMATIC = 'automatic';
const DOC = { page: 'thread-checks' } as const;

function choiceId(reviewer: ThreadReviewer): string {
  return `${reviewer.provider}:${reviewer.model}`;
}

type Capabilities = ReadonlyMap<string, ProviderCapabilities | undefined>;

function modelsOf(provider: ProviderSetup, capabilities: Capabilities) {
  const connection = provider.connection;
  if (!connection) return [];
  if (connection.method !== 'cli') return connection.models;
  return (capabilities.get(provider.id)?.models ?? []).map((model) => ({
    id: model.id,
    label: model.label ?? model.id,
  }));
}

function reviewerChoices(
  providers: readonly ProviderSetup[],
  capabilities: Capabilities,
): PickerChoice[] {
  const automatic = {
    id: AUTOMATIC,
    label: 'Automatic',
    description: 'A strong model from another provider, else another model of the same one.',
  };
  const models = providers.flatMap((provider) =>
    modelsOf(provider, capabilities).map((model) => ({
      id: choiceId({ provider: provider.id, model: model.id }),
      label: `${provider.name} · ${model.label}`,
    })),
  );
  return [automatic, ...models];
}

function savedChoice(reviewer: ThreadReviewer, providers: readonly ProviderSetup[]): PickerChoice {
  const provider = providers.find((item) => item.id === reviewer.provider);
  return {
    id: choiceId(reviewer),
    label: `${provider?.name ?? reviewer.provider} · ${reviewer.model}`,
  };
}

function reviewerOf(id: string): ThreadReviewer | null {
  if (id === AUTOMATIC) return null;
  const split = id.indexOf(':');
  return { provider: id.slice(0, split), model: id.slice(split + 1) };
}

function ReviewerSetting({
  saved,
  providers,
}: {
  saved: ThreadReviewer | null;
  providers: readonly ProviderSetup[];
}) {
  const api = useApi();
  const hintId = useId();
  const setting = useProfileSetting(saved, (value) => ({ threadReviewer: value }));
  const cli = providers.filter((provider) => provider.connection?.method === 'cli');
  const loaded = useQueries({
    queries: cli.map((provider) => capabilitiesQuery(provider.id, api)),
  });
  const capabilities = new Map(cli.map((provider, index) => [provider.id, loaded[index]?.data]));
  const listed = reviewerChoices(providers, capabilities);
  const current = setting.value ? choiceId(setting.value) : AUTOMATIC;
  const unread = cli.some(
    (provider, index) => provider.id === setting.value?.provider && !loaded[index]?.isSuccess,
  );
  const keepSaved = unread && !listed.some((choice) => choice.id === current);
  const choices = keepSaved ? [...listed, savedChoice(setting.value!, providers)] : listed;
  const known = choices.some((choice) => choice.id === current);
  return (
    <SettingRow
      label={THREAD_REVIEWER_LABEL}
      hint={
        setting.error ??
        (known
          ? 'Never the model that did the work. A chosen model that is not connected falls back to Automatic.'
          : 'The chosen model is not connected, so Automatic picks the reviewer.')
      }
      hintId={hintId}
      doc={DOC}
    >
      <ChoicePicker
        label={THREAD_REVIEWER_LABEL}
        choices={choices}
        value={known ? current : AUTOMATIC}
        describedBy={hintId}
        onChange={(id) => setting.set(reviewerOf(id))}
      />
    </SettingRow>
  );
}

export function CheckThreadsSettings({
  profile,
  providers,
}: {
  profile: Profile;
  providers: readonly ProviderSetup[];
}) {
  return (
    <section className="spark-group" aria-labelledby="chats-checks">
      <h4 id="chats-checks">Thread checks</h4>
      <ProfileSwitchSetting
        enabled={profile.checkThreads}
        label={CHECK_THREADS_LABEL}
        info="When a thread changes code, a different model reviews its work before the report reaches the camp conversation. Problems it finds go back to the thread for one fix."
        doc={DOC}
        hint={(on) =>
          on
            ? 'A different model reviews each thread that changed code before its report is sent.'
            : 'Reports are sent as the thread wrote them, unchecked.'
        }
        toUpdate={(value) => ({ checkThreads: value })}
      />
      {profile.checkThreads && (
        <ReviewerSetting saved={profile.threadReviewer} providers={providers} />
      )}
    </section>
  );
}
