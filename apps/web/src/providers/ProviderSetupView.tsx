import { useState } from 'react';
import { AnimatePresence, motion, type Variants } from 'motion/react';
import { useQueries, useQuery } from '@tanstack/react-query';
import type {
  AdvisorSetup,
  ConnectableId,
  ProviderId,
  ProviderSetup,
} from '@spark-outpost/contracts';
import { capabilitiesQuery, useApi } from '../api/client.ts';
import { useCustomAgents } from '../api/custom-agents.ts';
import { createHomeApi, homeKeys } from '../home/home-api.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { modelLabel } from '../home/provider-status.ts';
import { useReducedMotion } from '../ui/motion.ts';
import { relativeTime } from '../ui/relative-time.ts';
import { slide } from '../ui/transitions.tsx';
import { AgentDetail } from './agents/AgentDetail.tsx';
import type { StartAgentChat } from './agents/StartChatButton.tsx';
import { ProviderConfigure } from './ProviderConfigure.tsx';
import { ProviderTiles, type TileItem } from './ProviderTiles.tsx';
import { tileStatus, type VerifyFailure } from './tile-status.ts';
import '../ui/controls.css';
import './providers.css';
import './provider-tiles.css';

const OFFSET = 32;
const KEYCHAIN_POLL_MS = 3000;

function KeychainNotice() {
  return (
    <p className="keychain-notice" role="status">
      macOS is asking to let Spark use the keychain, where your keys are stored. Find that prompt
      and click <b>Always Allow</b> so Spark can read them without asking again.
    </p>
  );
}

const views: Variants = {
  enter: (direction: number) => ({ opacity: 0, x: OFFSET * direction, scale: 0.98 }),
  center: { opacity: 1, x: 0, scale: 1 },
  exit: (direction: number) => ({ opacity: 0, x: -OFFSET * direction, scale: 0.98 }),
};

interface ProviderSetupViewProps {
  providers: ProviderSetup[];
  advisors: AdvisorSetup[];
  defaultProvider: ProviderId | null;
  openId: ConnectableId | null;
  onOpenChange: (id: ConnectableId | null) => void;
  openAgentId?: string | null;
  onOpenAgent?: ((agentId: string | null) => void) | undefined;
  onStartChat?: StartAgentChat;
  onVerifyStart?: () => void;
  onVerifyOutcome?: (outcome: 'success' | 'failure') => void;
  density: 'compact' | 'roomy';
}

function useModelLabels(providers: ProviderSetup[]) {
  const connected = providers.filter((provider) => provider.connection);
  const api = useApi();
  const capabilities = useQueries({
    queries: connected.map((provider) => ({
      ...capabilitiesQuery(provider.id, api),
      retry: false,
    })),
  });
  return new Map(
    connected.map((provider, index) => {
      const caps = capabilities[index]?.data;
      const label = modelLabel(provider.connection, caps?.models ?? [], caps?.defaultModel ?? null);
      return [provider.id, label];
    }),
  );
}

export function ProviderSetupView({
  providers,
  advisors,
  defaultProvider,
  openId,
  onOpenChange,
  openAgentId = null,
  onOpenAgent,
  onStartChat,
  onVerifyStart,
  onVerifyOutcome,
  density,
}: ProviderSetupViewProps) {
  const [failures, setFailures] = useState<Partial<Record<ConnectableId, VerifyFailure>>>({});
  const [lastOpened, setLastOpened] = useState<ConnectableId | null>(null);
  const [lastAgent, setLastAgent] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [shownAgentId, setShownAgentId] = useState(openAgentId);
  const [addRound, setAddRound] = useState(0);
  if (openAgentId !== shownAgentId) {
    setShownAgentId(openAgentId);
    if (openAgentId === 'new') setAddRound((round) => round + 1);
  }
  const [direction, setDirection] = useState<1 | -1>(1);
  const reduced = useReducedMotion();
  const homeApi = usePlaceApi(createHomeApi);
  const health = useQuery({
    queryKey: homeKeys.health,
    queryFn: homeApi.health,
    refetchInterval: (query) => (query.state.data?.keychainWaiting ? KEYCHAIN_POLL_MS : false),
  });
  const models = useModelLabels(providers);
  const customAgents = useCustomAgents(onOpenAgent !== undefined);
  const connectedCount = providers.filter((provider) => provider.connection).length;

  const itemFor = (setup: ProviderSetup | AdvisorSetup): TileItem => {
    const issue = health.data?.issues.find((entry) => entry.provider === setup.id) ?? null;
    const isProvider = !('role' in setup);
    return {
      setup,
      status: tileStatus(setup, issue, failures[setup.id] ?? null, relativeTime),
      model: isProvider
        ? (models.get(setup.id) ?? null)
        : setup.connection
          ? (setup.connection.model ?? null)
          : null,
      isDefault: isProvider && connectedCount > 1 && setup.id === defaultProvider,
    };
  };

  const providerItems = providers.map(itemFor);
  const advisorItems = advisors.map(itemFor);
  const open = [...providerItems, ...advisorItems].find((item) => item.setup.id === openId);
  const openAgent =
    openAgentId && openAgentId !== 'new'
      ? (customAgents.agents.find((agent) => agent.id === openAgentId) ?? null)
      : null;
  const showAgent = onOpenAgent && (openAgentId === 'new' || openAgent !== null);

  const show = (id: ConnectableId | null) => {
    setDirection(id ? 1 : -1);
    onOpenChange(id);
  };

  const showAgentView = (agentId: string | null) => {
    setDirection(agentId ? 1 : -1);
    if (agentId && openAgentId === 'new') setCreated(agentId);
    if (!agentId) {
      setLastAgent(openAgentId);
      setLastOpened(null);
    }
    onOpenAgent?.(agentId);
  };

  const recordFailure = (id: ConnectableId, failure: VerifyFailure | null) =>
    setFailures((current) => {
      const next = { ...current };
      if (failure) next[id] = failure;
      else delete next[id];
      return next;
    });

  return (
    <div className="psetup">
      {health.data?.keychainWaiting && <KeychainNotice />}
      <AnimatePresence mode="popLayout" initial={false} custom={direction}>
        <motion.div
          key={
            showAgent
              ? openAgentId === 'new' || openAgentId === created
                ? `agent-new-${addRound}`
                : `agent-${openAgentId}`
              : open
                ? open.setup.id
                : 'tiles'
          }
          className="psetup-view"
          custom={direction}
          variants={views}
          initial="enter"
          animate="center"
          exit="exit"
          transition={reduced ? { duration: 0 } : slide}
        >
          {showAgent ? (
            <AgentDetail
              agent={openAgent}
              density={density}
              onOpen={showAgentView}
              onStartChat={onStartChat}
            />
          ) : open ? (
            <ProviderConfigure
              density={density}
              setup={open.setup}
              status={open.status}
              isDefault={open.isDefault}
              canMakeDefault={
                !('role' in open.setup) &&
                connectedCount > 1 &&
                open.setup.connection !== null &&
                open.setup.id !== defaultProvider
              }
              onVerifyStart={onVerifyStart}
              onVerifyOutcome={onVerifyOutcome}
              onFailure={(failure) => recordFailure(open.setup.id, failure)}
              onClose={() => {
                setLastOpened(open.setup.id);
                setLastAgent(null);
                show(null);
              }}
            />
          ) : (
            <ProviderTiles
              providers={providerItems}
              advisors={advisorItems}
              agents={onOpenAgent ? customAgents.agents : null}
              focusId={lastOpened}
              agentFocusId={lastAgent}
              onOpen={show}
              onOpenAgent={showAgentView}
            />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
