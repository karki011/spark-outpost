import { ProfileSwitchSetting } from './ProfileSwitchSetting.tsx';

export const CLAUDE_CONNECTORS_LABEL = 'Use my claude.ai connectors';

export function ClaudeConnectorsSetting({ enabled }: { enabled: boolean }) {
  return (
    <ProfileSwitchSetting
      enabled={enabled}
      label={CLAUDE_CONNECTORS_LABEL}
      info="Claude chats signed in with your Claude account can use the connectors you set up on claude.ai, such as Slack or Gmail. Every connector call goes through Spark: it follows the chat's agent mode, is recorded and counts as sending data out."
      doc={{ page: 'claude-connectors' }}
      hint={(on) =>
        on
          ? 'On for Claude chats from their next turn. Change it on your Mac.'
          : 'Off. Claude chats can’t use your claude.ai connectors.'
      }
      toUpdate={(value) => ({ claudeAiConnectors: value })}
    />
  );
}
