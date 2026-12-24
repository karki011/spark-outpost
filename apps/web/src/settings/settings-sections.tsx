import type { ReactNode } from 'react';
import type { RemoteSwitch, SetupState } from '@spark-outpost/contracts';
import { CALENDAR_BRIEF_LABEL, CALENDAR_NOTIFY_ROWS } from '../calendar/CalendarNotifySettings.tsx';
import { ModelsSection } from '../models/ModelsSection.tsx';
import { ConnectorGrid } from '../onboarding/ToolsStep.tsx';
import { ProviderSetupView } from '../providers/ProviderSetupView.tsx';
import { startAgentChat } from '../providers/agents/start-agent-chat.ts';
import {
  routeToAgent,
  routeToProvider,
  useRoutedAgent,
  useRoutedProvider,
} from '../providers/provider-route.ts';
import { APPEARANCE_ROWS, AppearanceSettings } from '../theme/AppearanceSettings.tsx';
import { UsageSection } from '../usage/UsageSection.tsx';
import { ProfileSection } from '../spark/ProfileSection.tsx';
import { ASSISTANT_ROWS, SparkAssistantSection } from './assistant/SparkAssistantSection.tsx';
import { HISTORY_LABEL } from './memory/history/history-words.ts';
import { ABOUT_ME_LABEL, MemorySection } from './memory/MemorySection.tsx';
import { NAME_LABEL, PERSONALITY_LABEL } from '../spark/SparkSettings.tsx';
import { LEVEL_LABEL } from './setting-labels.ts';
import {
  BREAK_LABEL,
  COLD_LABEL,
  COMPACT_LABEL,
  IDLE_COMPACT_LABEL,
  WARN_LABEL,
} from '../spark/CompactionSettings.tsx';
import { HANDOFF_LABEL } from '../spark/HandoffSetting.tsx';
import { INSTRUCTIONS_LABEL } from '../spark/AgentInstructionsSetting.tsx';
import { MEETING_MODEL_ROWS } from '../meetings/index.ts';
import { MORNING_BRIEF_LABEL } from '../spark/MorningBriefSetting.tsx';
import { ResetSection, KEEP_KEYS_LABEL } from '../reset/ResetSection.tsx';
import { HelpSection, helpRows } from '../help/HelpSection.tsx';
import { AUTO_CONTINUE_LABEL } from './AutoContinueSetting.tsx';
import { ACP_V2_LABEL } from './AcpV2Setting.tsx';
import { CLAUDE_CONNECTORS_LABEL } from './ClaudeConnectorsSetting.tsx';
import { ARCHIVE_INACTIVE_LABEL } from './ArchiveInactiveSetting.tsx';
import { CODE_MODE_LABEL } from './CodeModeSetting.tsx';
import { SUGGEST_LABEL } from './SuggestSetting.tsx';
import { PLUGINS_LABEL } from './PluginsSettings.tsx';
import { COLLAPSE_TURNS_LABEL } from './CollapseTurnsSetting.tsx';
import { BUSY_ENTER_LABEL } from './BusyEnterSetting.tsx';
import { BrowserSection, SIGNED_IN_SITES_LABEL, SIGN_OUT_ALL_LABEL } from './BrowserSection.tsx';
import { CLEAR_HISTORY_LABEL } from './BrowserHistorySetting.tsx';
import { ARCHIVE_LABEL } from './BrowserArchiveSetting.tsx';
import { LINKS_IN_LABEL } from './BrowserLinksSetting.tsx';
import { SEARCH_ENGINE_LABEL } from './BrowserSearchSetting.tsx';
import { ChatsSection } from './ChatsSection.tsx';
import { CHECK_THREADS_LABEL, THREAD_REVIEWER_LABEL } from './CheckThreadsSetting.tsx';
import { REPOS_FOLDERS_LABEL } from './ReposFoldersSetting.tsx';
import { COMPANION_LABEL } from './CompanionSetting.tsx';
import { islandRows } from './DesktopCompanionSetting.tsx';
import { MAC_CONTROL_LABEL, MacControlSection } from './MacControlSection.tsx';
import { McpSection } from './mcp/McpSection.tsx';
import { HOSTED_SPARK_ROWS, HostedSparkSection } from '../hosted-sparks/HostedSparkSection.tsx';
import { NotificationsSection } from './NotificationsSection.tsx';
import { privacyScreenRows, PrivacyScreenSection } from './PrivacyScreenSection.tsx';
import { ProjectsSection } from './ProjectsSection.tsx';
import { GithubSection, githubRows } from './GithubSection.tsx';
import { HealthSection } from './health/HealthSection.tsx';
import { SPARK_RULES_ROWS } from './spark-rules/rule-rows.ts';
import { SparkRulesSection } from './spark-rules/SparkRulesSection.tsx';
import { TERMINAL_RECORD_LABEL } from './TerminalRecordSetting.tsx';
import { UPDATE_ROWS, UpdatesSection } from './UpdatesSection.tsx';
import { VOICE_ROWS, VoiceSection } from './VoiceSection.tsx';
import { WIDE_WINDOW_LABEL } from './WideWindowSetting.tsx';
import * as icons from './settings-icons.tsx';
import { sectionAvailable, type SettingsPage, type SettingsSection } from './section-ids.ts';
import { PreparedSetups } from '../setup-drafts/PreparedSetups.tsx';
import { CONNECTOR_SETUPS, PROVIDER_SETUPS } from '../setup-drafts/setup-groups.ts';

export const SETTINGS_GROUPS = [
  { id: 'general', title: 'General' },
  { id: 'agents', title: 'Agents' },
  { id: 'work', title: 'Work' },
  { id: 'connections', title: 'Connections' },
  { id: 'app', title: 'App' },
] as const;

type SettingsGroup = (typeof SETTINGS_GROUPS)[number]['id'];

interface SectionBodyProps {
  setup: SetupState | undefined;
  off: boolean;
  onOpenChat: (conversationId: string) => void;
}

export interface SettingsClient {
  remote: boolean;
  calendar: boolean;
}

export interface SettingsPartEntry {
  id: SettingsSection;
  title: string;
  help?: string;
  remoteSwitch?: RemoteSwitch | undefined;
  rows?: ((client: SettingsClient) => readonly string[]) | undefined;
  render: (props: SectionBodyProps) => ReactNode;
}

export interface SettingsSectionEntry {
  id: SettingsPage;
  help?: string;
  group: SettingsGroup;
  label: string;
  icon: ReactNode;
  remoteSwitch?: RemoteSwitch;
  rows?: (client: SettingsClient) => readonly string[];
  render?: (props: SectionBodyProps) => ReactNode;
  parts?: readonly SettingsPartEntry[];
  tabs?: boolean;
}

interface ProvidersBodyProps {
  setup: SetupState;
  onOpenChat: (conversationId: string) => void;
}

function ProvidersBody({ setup, onOpenChat }: ProvidersBodyProps) {
  const routedProvider = useRoutedProvider();
  const routedAgent = useRoutedAgent();
  return (
    <ProviderSetupView
      density="compact"
      providers={setup.providers}
      advisors={setup.advisors}
      defaultProvider={setup.profile.defaultProvider}
      openId={routedProvider}
      onOpenChange={routeToProvider}
      openAgentId={routedAgent}
      onOpenAgent={routeToAgent}
      onStartChat={async (agentId) => onOpenChat(await startAgentChat(agentId))}
    />
  );
}

const CONNECTORS_LEDE =
  'GitHub lets Ship open pull requests and Spark follow up on them. Jira and Linear bring your tickets into Spark. Slack works through slackcli, a command-line tool agents run as you.';

export const SETTINGS_SECTIONS = [
  {
    id: 'spark',
    group: 'general',
    label: 'General',
    icon: icons.PROFILE_ICON,
    parts: [
      {
        id: 'spark',
        title: 'Profile & personality',
        remoteSwitch: 'settings',
        rows: () => [NAME_LABEL, PERSONALITY_LABEL],
        render: ({ setup }) => setup && <ProfileSection setup={setup} />,
      },
      {
        id: 'look',
        title: 'Appearance',
        rows: () => APPEARANCE_ROWS,
        render: () => <AppearanceSettings compact />,
      },
      {
        id: 'lock',
        title: 'Privacy screen',
        rows: ({ remote }) => (remote ? [] : privacyScreenRows()),
        render: () => <PrivacyScreenSection />,
      },
    ],
  },
  {
    id: 'assistant',
    group: 'general',
    label: 'Spark assistant',
    help: 'Ask Spark answers questions about your chats from the island and, when you ask, acts on them.',
    icon: icons.ASSISTANT_ICON,
    remoteSwitch: 'settings',
    rows: () => ASSISTANT_ROWS,
    render: ({ setup, onOpenChat }) =>
      setup && <SparkAssistantSection setup={setup} onOpenChat={onOpenChat} />,
  },
  {
    id: 'memory',
    group: 'general',
    label: 'Memory',
    icon: icons.MEMORY_ICON,
    rows: ({ remote }) => (remote ? [] : [ABOUT_ME_LABEL, HISTORY_LABEL]),
    render: ({ onOpenChat }) => <MemorySection onOpenChat={onOpenChat} />,
  },
  {
    id: 'voice',
    group: 'general',
    label: 'Voice',
    icon: icons.VOICE_ICON,
    rows: () => VOICE_ROWS,
    render: () => <VoiceSection />,
  },
  {
    id: 'notifications',
    group: 'general',
    label: 'Notifications',
    icon: icons.NOTIFICATIONS_ICON,
    remoteSwitch: 'settings',
    rows: ({ calendar, remote }) => [
      MORNING_BRIEF_LABEL,
      ...(calendar ? [CALENDAR_BRIEF_LABEL] : []),
      COMPANION_LABEL,
      ...(calendar ? CALENDAR_NOTIFY_ROWS : []),
      ...(remote ? [] : MEETING_MODEL_ROWS),
      ...islandRows(),
    ],
    render: ({ setup }) => setup && <NotificationsSection profile={setup.profile} />,
  },
  {
    id: 'ai',
    group: 'agents',
    label: 'AI providers',
    icon: icons.PROVIDERS_ICON,
    tabs: true,
    parts: [
      {
        id: 'ai',
        title: 'Providers',
        remoteSwitch: 'connections',
        render: ({ setup, onOpenChat }) =>
          setup && (
            <>
              <PreparedSetups targets={PROVIDER_SETUPS} />
              <ProvidersBody setup={setup} onOpenChat={onOpenChat} />
            </>
          ),
      },
      {
        id: 'models',
        title: 'Models',
        remoteSwitch: 'settings',
        render: () => <ModelsSection />,
      },
    ],
  },
  {
    id: 'usage',
    group: 'agents',
    label: 'Usage',
    help: "Tokens and cost for every reply, by provider. Claude reports its cost. Codex reports tokens only, so its cost is estimated from OpenAI's list prices and marked with ~.",
    icon: icons.USAGE_ICON,
    render: () => <UsageSection />,
  },
  {
    id: 'projects',
    group: 'work',
    label: 'Camps',
    help: 'Manage linked folders and work locations. To trust a folder, open Agent setup in one of its chats.',
    icon: icons.PROJECTS_ICON,
    remoteSwitch: 'settings',
    rows: () => [REPOS_FOLDERS_LABEL],
    render: () => <ProjectsSection />,
  },
  {
    id: 'chats',
    group: 'work',
    label: 'Chats & autonomy',
    icon: icons.CHATS_ICON,
    remoteSwitch: 'settings',
    rows: () => [
      LEVEL_LABEL,
      AUTO_CONTINUE_LABEL,
      WARN_LABEL,
      COMPACT_LABEL,
      BREAK_LABEL,
      IDLE_COMPACT_LABEL,
      COLD_LABEL,
      HANDOFF_LABEL,
      SUGGEST_LABEL,
      BUSY_ENTER_LABEL,
      WIDE_WINDOW_LABEL,
      COLLAPSE_TURNS_LABEL,
      ARCHIVE_INACTIVE_LABEL,
      CHECK_THREADS_LABEL,
      THREAD_REVIEWER_LABEL,
      CODE_MODE_LABEL,
      ACP_V2_LABEL,
      CLAUDE_CONNECTORS_LABEL,
      INSTRUCTIONS_LABEL,
      TERMINAL_RECORD_LABEL,
      PLUGINS_LABEL,
    ],
    render: ({ setup }) =>
      setup && <ChatsSection profile={setup.profile} providers={setup.providers} />,
  },
  {
    id: 'pulls',
    group: 'work',
    label: 'GitHub',
    help: 'Choose who reviews incoming requests and how Spark follows up on your pull requests.',
    icon: icons.PULL_REQUESTS_ICON,
    remoteSwitch: 'settings',
    rows: githubRows,
    render: ({ setup }) => setup && <GithubSection profile={setup.profile} />,
  },
  {
    id: 'rules',
    group: 'work',
    label: 'Spark rules',
    help: "Nothing set means the agent's mode decides, like any other tool. Set a rule to allow, ask or refuse it in every mode.",
    icon: icons.SPARK_RULES_ICON,
    rows: () => SPARK_RULES_ROWS,
    render: () => <SparkRulesSection />,
  },
  {
    id: 'tools',
    group: 'connections',
    label: 'Connectors',
    help: CONNECTORS_LEDE,
    icon: icons.CONNECTORS_ICON,
    tabs: true,
    parts: [
      {
        id: 'tools',
        title: 'Connectors',
        remoteSwitch: 'connections',
        render: () => (
          <>
            <PreparedSetups targets={CONNECTOR_SETUPS} />
            <ConnectorGrid paged />
          </>
        ),
      },
      {
        id: 'mcp',
        title: 'MCP servers',
        remoteSwitch: 'connections',
        render: ({ off }) => !off && <McpSection />,
      },
    ],
  },
  {
    id: 'hosted',
    group: 'connections',
    label: 'Hosted Spark',
    help: 'A Spark your team runs on a server. Chats you run there work on a fresh clone of the repository and keep going when this Mac sleeps.',
    icon: icons.HOSTED_SPARK_ICON,
    rows: () => HOSTED_SPARK_ROWS,
    render: () => <HostedSparkSection />,
  },
  {
    id: 'browser',
    group: 'connections',
    label: 'Browser pane',
    icon: icons.BROWSER_ICON,
    rows: () => [
      LINKS_IN_LABEL,
      SIGNED_IN_SITES_LABEL,
      SIGN_OUT_ALL_LABEL,
      SEARCH_ENGINE_LABEL,
      ARCHIVE_LABEL,
      CLEAR_HISTORY_LABEL,
    ],
    render: () => <BrowserSection />,
  },
  {
    id: 'mac',
    group: 'connections',
    label: 'Mac control',
    icon: icons.MAC_CONTROL_ICON,
    rows: () => [MAC_CONTROL_LABEL],
    render: ({ setup }) => setup && <MacControlSection profile={setup.profile} />,
  },
  {
    id: 'health',
    group: 'app',
    label: 'Health',
    help: 'Problems Spark found, and where to fix each one.',
    icon: icons.HEALTH_ICON,
    render: ({ onOpenChat }) => <HealthSection onOpenChat={onOpenChat} />,
  },
  {
    id: 'about',
    group: 'app',
    label: 'About',
    icon: icons.HELP_ICON,
    parts: [
      {
        id: 'updates',
        title: 'Updates',
        help: 'Spark Outpost gets updates in the background and installs them when you quit or restart. It never restarts while agents are working.',
        rows: () => UPDATE_ROWS,
        render: () => <UpdatesSection />,
      },
      {
        id: 'help',
        title: 'Help',
        rows: helpRows,
        render: () => <HelpSection />,
      },
      {
        id: 'reset',
        title: 'Reset',
        remoteSwitch: 'reset',
        rows: () => [KEEP_KEYS_LABEL],
        render: () => <ResetSection />,
      },
    ],
  },
] as const satisfies readonly SettingsSectionEntry[];

export type { SettingsSection };

const ALL_SECTIONS: readonly SettingsSectionEntry[] = SETTINGS_SECTIONS;

export function partsOf(entry: SettingsSectionEntry): SettingsPartEntry[] {
  if (entry.parts) return entry.parts.filter((part) => sectionAvailable(part.id));
  return [
    {
      id: entry.id,
      title: entry.label,
      remoteSwitch: entry.remoteSwitch,
      rows: entry.rows,
      render: entry.render ?? (() => null),
    },
  ];
}

export function availableSections(): SettingsSectionEntry[] {
  return ALL_SECTIONS.filter((entry) => sectionAvailable(entry.id));
}

export function groupTitle(group: SettingsGroup): string {
  return SETTINGS_GROUPS.find((entry) => entry.id === group)!.title;
}
