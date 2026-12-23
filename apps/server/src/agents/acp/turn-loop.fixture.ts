import type * as acp from '@agentclientprotocol/sdk/unstable';
import type { PromptLoop } from './turn-loop.ts';

type SessionMessage = Awaited<ReturnType<PromptLoop['session']['nextUpdate']>>;

export function scriptedSession() {
  const queued: SessionMessage[] = [];
  let wake: (() => void) | null = null;
  const say = (message: SessionMessage) => {
    queued.push(message);
    wake?.();
    wake = null;
  };
  const nextUpdate = async (): Promise<SessionMessage> => {
    while (queued.length === 0) {
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
    return queued.shift()!;
  };
  const stop = (_meta: Record<string, unknown>) =>
    say({ kind: 'stop', stopReason: 'end_turn', response: { stopReason: 'end_turn', _meta } });
  const update = (sent: acp.SessionUpdate) =>
    say({
      kind: 'session_update',
      notification: { sessionId: 'root', update: sent },
      update: sent,
    });
  return { nextUpdate, stop, update };
}
