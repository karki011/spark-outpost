import '../spark/spark.css';
import { useId } from 'react';
import { Button } from '../ui/Button.tsx';
import { SettingRow } from './SettingRow.tsx';
import { useProfileSetting } from './use-profile-setting.ts';
import { providerName, type Profile, type ProviderSetup } from '@spark-outpost/contracts';
import { AgentInstructionsSetting } from '../spark/AgentInstructionsSetting.tsx';
import { CompactionSettings } from '../spark/CompactionSettings.tsx';
import { LevelSetting } from '../spark/LevelSetting.tsx';
import { SettingsGroup } from './SettingsGroup.tsx';
import { ProfileSwitchSetting } from './ProfileSwitchSetting.tsx';
import { AcpV2Setting } from './AcpV2Setting.tsx';
import { ClaudeConnectorsSetting } from './ClaudeConnectorsSetting.tsx';
import { ArchiveInactiveSetting } from './ArchiveInactiveSetting.tsx';
import { CheckThreadsSettings } from './CheckThreadsSetting.tsx';
import { AutoContinueSetting } from './AutoContinueSetting.tsx';
import { CodeModeSetting } from './CodeModeSetting.tsx';
import { CollapseTurnsSetting } from './CollapseTurnsSetting.tsx';
import { PluginsSettings } from './PluginsSettings.tsx';
import { SuggestSetting } from './SuggestSetting.tsx';
import { BusyEnterSetting } from './BusyEnterSetting.tsx';
import { TerminalRecordSetting } from './TerminalRecordSetting.tsx';
import { WideWindowSetting } from './WideWindowSetting.tsx';

export const DELEGATION_LABEL = 'Agent delegation';
export const PAIRINGS_LABEL = 'Cross-provider delegation';
export function ChatsSection({
  profile,
  providers,
}: {
  profile: Profile;
  providers: readonly ProviderSetup[];
}) {
  return (
    <>
      <section className="spark-group" aria-labelledby="chats-autonomy">
        <h4 id="chats-autonomy">Autonomy</h4>
        <LevelSetting level={profile.defaultLevel} />
        <AutoContinueSetting seconds={profile.autoContinueSeconds} />
      </section>
      <section className="spark-group" aria-labelledby="chats-window">
        <h4 id="chats-window">Chat preferences</h4>
        <BusyEnterSetting action={profile.busyEnter} />
        <WideWindowSetting layout={profile.wideWindow} />
        <CollapseTurnsSetting enabled={profile.collapseFinishedTurns} />
        <SuggestSetting enabled={profile.suggestAsYouType} />
        <ArchiveInactiveSetting days={profile.archiveInactiveDays} />
      </section>
      <CheckThreadsSettings profile={profile} providers={providers} />
      <CompactionSettings profile={profile} />
      <SettingsGroup title="Agent sessions" expanded={Boolean(profile.agentInstructionsFileError)}>
        <ProfileSwitchSetting
          label={DELEGATION_LABEL}
          enabled={profile.chatDelegation ?? true}
          info="Let the lead split independent work across agents. Turn off to disable new Spark threads and native Claude and Codex subagents in chats. Existing workers and scheduled workflows continue."
          hint={(on) =>
            on ? 'Small tasks stay with the lead.' : 'The lead works alone starting next turn.'
          }
          toUpdate={(chatDelegation) => ({ chatDelegation })}
        />
        {profile.chatDelegation !== false ? (
          <SavedProviders pairs={profile.delegationPairs ?? []} />
        ) : null}
        <CodeModeSetting enabled={profile.codeMode} unavailable={profile.codeModeUnavailable} />
        <AcpV2Setting enabled={profile.acpV2 ?? false} />
        <ClaudeConnectorsSetting enabled={profile.claudeAiConnectors} />
        <AgentInstructionsSetting profile={profile} />
        <TerminalRecordSetting enabled={profile.terminalRecordLikeChat} />
      </SettingsGroup>
      <PluginsSettings />
    </>
  );
}

function SavedProviders({ pairs }: { pairs: string[] }) {
  const id = useId();
  const setting = useProfileSetting(false, () => ({ forgetDelegationPairs: true }));
  return (
    <SettingRow
      label={PAIRINGS_LABEL}
      hintId={id}
      inline
      hint={
        setting.error ??
        (pairs.length
          ? pairs.map((pair) => pair.split('>').map(providerName).join(' → ')).join(', ')
          : 'Spark asks before another provider receives work. Choose Always allow on a plan to save a pairing.')
      }
    >
      <Button
        small
        tone="line"
        disabled={setting.value || !pairs.length}
        onClick={() => setting.set(true)}
      >
        Ask again for all
      </Button>
    </SettingRow>
  );
}
