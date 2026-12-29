import type { ConversationDetail, Run } from '@spark-outpost/contracts';
import { AgentDockTarget } from '../subagents/BackgroundAgents.tsx';
import { ComposerStatus } from '../status/ComposerStatus.tsx';
import type { StatusStore } from '../status/status-store.ts';
import type { StopControl } from '../use-stop.ts';
import { NowBand } from './NowBand.tsx';

const NO_RUNS: Run[] = [];

interface ComposerTopProps {
  store: StatusStore;
  detail: ConversationDetail | undefined;
  activeRunId: string | null;
  stop: StopControl;
  queued: number;
  onOpenChat: (conversationId: string) => void;
}

export function ComposerTop({
  store,
  detail,
  activeRunId,
  stop,
  queued,
  onOpenChat,
}: ComposerTopProps) {
  return (
    <>
      <AgentDockTarget />
      <ComposerStatus
        store={store}
        runs={detail?.runs ?? NO_RUNS}
        activeRunId={activeRunId}
        provider={detail?.settings.provider ?? ''}
        queued={queued}
      />
      {detail && <NowBand detail={detail} store={store} stop={stop} onOpenChat={onOpenChat} />}
    </>
  );
}
