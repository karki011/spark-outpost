import { usageOf, type createTerminalLive } from '../terminal-live.ts';

type TerminalLiveApi = ReturnType<typeof createTerminalLive>;

export const terminalUsageKey = (conversationId: string) =>
  ['native-terminal', conversationId, 'usage'] as const;

export const terminalUsageQuery = (terminalLive: TerminalLiveApi, conversationId: string) => ({
  queryKey: terminalUsageKey(conversationId),
  queryFn: async () => usageOf(await terminalLive.load(conversationId)),
});
