import { useQuery } from '@tanstack/react-query';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { needsInput } from '@spark-outpost/contracts';
import { isRunning } from '../conversations/row-state.ts';
import { usePaneRemote } from '../phone/use-pane-remote.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createTerminalLive } from '../terminal/terminal-live.ts';
import { terminalUsageQuery } from '../terminal/usage/terminal-usage-api.ts';
import { isTerminalSession, sessionLine, waitsOnCard, type SessionLine } from './session-line.ts';

const LIVE_REFRESH_MS = 2000;

function isLiveSession(chat: ConversationSummary): boolean {
  return isRunning(chat) || needsInput(chat);
}

export function useSessionLine(chat: ConversationSummary, shown = true): SessionLine {
  const { remote } = usePaneRemote();
  const terminalLive = usePlaceApi(createTerminalLive);
  const live = isLiveSession(chat);
  const usage = useQuery({
    ...terminalUsageQuery(terminalLive, chat.id),
    enabled: !remote && isTerminalSession(chat) && !waitsOnCard(chat) && (live || shown),
    refetchInterval: (query) => (live && query.state.status !== 'error' ? LIVE_REFRESH_MS : false),
    retry: false,
  });
  return sessionLine(chat, usage.data);
}
