import { useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { createAgentConfigApi } from '../../api/agent-config.ts';
import { useInstalledAgents } from '../../api/agent-installs.ts';
import { queryKeys, useApi } from '../../api/client.ts';
import { useCustomAgents } from '../../api/custom-agents.ts';
import { createModelCardsApi, modelCardsKey } from '../../api/model-cards.ts';
import { createSetupApi, setupKey } from '../../api/setup.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { useCalendarStatus } from '../../calendar/use-calendar.ts';
import { agentConfigQuery } from '../../chat/project/use-agent-config.ts';
import { useProjects } from '../../chat/project/use-chat-repos.ts';
import { usePageHidden } from '../../ui/use-page-hidden.ts';
import { desktopSpeech, useSpeechStatus } from '../../voice/speech-bridge.ts';
import { useMacControlStatus } from '../mac-control-status.ts';
import { useSparkRules } from '../spark-rules/use-spark-rules.ts';
import { useUserPlugins } from '../use-user-plugins.ts';
import { createCloudflareApi, cloudflareKeys } from '../../cloudflare/cloudflare-api.ts';
import {
  agentsHealth,
  cloudflareHealth,
  failedChatsHealth,
  helpersHealth,
  modelsHealth,
  pluginsHealth,
  projectsHealth,
  providersHealth,
  quietTurnsHealth,
  rulesHealth,
  terminalsHealth,
  type HealthItem,
} from './health-model.ts';

const CLOUDFLARE_POLL_MS = 30_000;
const QUIET_TURNS_POLL_MS = 30_000;

export type HealthSourceState = 'checking' | 'failed' | 'ready';

export interface HealthSource {
  id: string;
  label: string;
  state: HealthSourceState;
  items: HealthItem[];
}

function stateOf(
  queries: readonly Pick<UseQueryResult, 'isPending' | 'isError'>[],
): HealthSourceState {
  if (queries.some((query) => query.isError)) return 'failed';
  if (queries.some((query) => query.isPending)) return 'checking';
  return 'ready';
}

function source<T>(
  id: string,
  label: string,
  query: UseQueryResult<T>,
  items: (data: T) => HealthItem[],
): HealthSource {
  const state = stateOf([query]);
  return { id, label, state, items: query.data === undefined ? [] : items(query.data) };
}

function useProjectsSource(): HealthSource {
  const projects = useProjects();
  const configApi = usePlaceApi(createAgentConfigApi);
  const list = projects.data ?? [];
  const configs = useQueries({
    queries: list.map((project) => agentConfigQuery(project.id, configApi)),
  });
  const items = projectsHealth(
    list.map((project, index) => ({
      project,
      config: configs[index]?.data,
      error: configs[index]?.error ?? null,
    })),
  );
  const pending = configs.filter((config) => config.isPending);
  return { id: 'projects', label: 'Camps', state: stateOf([projects, ...pending]), items };
}

function useHelpersSource(): HealthSource {
  const macControl = useMacControlStatus();
  const calendar = useCalendarStatus();
  const voice = useSpeechStatus();
  const voicePending = desktopSpeech() !== null && voice === null;
  const state = stateOf([macControl, calendar]);
  return {
    id: 'helpers',
    label: 'Helpers',
    state: state === 'ready' && voicePending ? 'checking' : state,
    items: helpersHealth({
      macControl: macControl.data ?? null,
      voice,
      calendar: calendar.data ?? null,
    }),
  };
}

function useCloudflareSource(): HealthSource {
  const cloudflareApi = usePlaceApi(createCloudflareApi);
  const refetchInterval = usePageHidden() ? false : CLOUDFLARE_POLL_MS;
  const connection = useQuery({
    queryKey: cloudflareKeys.connection,
    queryFn: cloudflareApi.connection,
    refetchInterval,
  });
  const reach = useQuery({
    queryKey: cloudflareKeys.reach,
    queryFn: cloudflareApi.reach,
    refetchInterval,
  });
  return {
    id: 'cloudflare',
    label: 'Cloudflare',
    state: stateOf([connection, reach]),
    items: cloudflareHealth(connection.data, reach.data),
  };
}

function useQuietTurnsSource(): HealthSource {
  const api = useApi();
  const turns = useQuery({
    queryKey: queryKeys.quietTurns,
    queryFn: api.listQuietTurns,
    refetchInterval: usePageHidden() ? false : QUIET_TURNS_POLL_MS,
  });
  return source('quiet-turns', 'Quiet turns', turns, quietTurnsHealth);
}

function useAgentsSource(): HealthSource {
  const { agents } = useCustomAgents();
  const any = agents.some((agent) => agent.source === 'registry');
  const installed = useInstalledAgents(any);
  if (!any) return { id: 'agents', label: 'Agents', state: 'ready', items: [] };
  return source('agents', 'Agents', installed, (data) => agentsHealth(data.agents));
}

export function useHealth(): HealthSource[] {
  const api = useApi();
  const setupApi = usePlaceApi(createSetupApi);
  const modelCardsApi = usePlaceApi(createModelCardsApi);
  const rules = useSparkRules();
  const plugins = useUserPlugins();
  const chats = useQuery({
    queryKey: queryKeys.healthConversations,
    queryFn: api.listHealthConversations,
  });
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get });
  const projects = useProjectsSource();
  const helpers = useHelpersSource();
  const cloudflare = useCloudflareSource();
  const agents = useAgentsSource();
  const modelCards = useQuery({ queryKey: modelCardsKey, queryFn: modelCardsApi.get });
  const quietTurns = useQuietTurnsSource();
  return [
    source('rules', 'Spark rules', rules, rulesHealth),
    projects,
    source('plugins', 'Plugins', plugins, (data) => pluginsHealth(data.plugins)),
    source('terminals', 'Terminal sessions', chats, terminalsHealth),
    source('chats', 'Chats', chats, failedChatsHealth),
    quietTurns,
    source('providers', 'AI providers', setup, (data) => providersHealth(data.providers)),
    agents,
    source('models', 'Models', modelCards, (data) => modelsHealth(data.retiringPicks)),
    cloudflare,
    helpers,
  ];
}
