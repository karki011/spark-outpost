import { ProfileSwitchSetting } from './ProfileSwitchSetting.tsx';

export const ACP_V2_LABEL = 'ACP v2 preview';

export function AcpV2Setting({ enabled }: { enabled: boolean }) {
  return (
    <ProfileSwitchSetting
      enabled={enabled}
      label={ACP_V2_LABEL}
      info="Spark tries version 2 of the Agent Client Protocol with every provider. Agents that only support v1 keep using it."
      doc={{ page: 'custom-agents', heading: 'acp-v2-preview' }}
      hint="Applies on the next agent connection. Running chats continue uninterrupted."
      toUpdate={(value) => ({ acpV2: value })}
    />
  );
}
