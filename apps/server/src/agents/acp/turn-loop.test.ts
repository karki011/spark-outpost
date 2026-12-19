import type * as acp from '@agentclientprotocol/sdk/unstable';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import type { ProviderOutput, ProviderTurn } from '../../providers/provider.ts';
import { createAttachmentFolder } from './attachment-files.ts';
import { createTurnMapper } from './subagent-updates.ts';
import { createRequestLog, runPrompts, type PromptLoop } from './turn-loop.ts';
import { stopMeta } from './turn-stop.ts';
import { createTurnTokens } from './turn-tokens.ts';

type SessionMessage = Awaited<ReturnType<PromptLoop['session']['nextUpdate']>>;

function agent() {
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

function run(session: Pick<ReturnType<typeof agent>, 'nextUpdate'>, laterWorkMs = 10_000) {
  const seen: acp.SessionUpdate[] = [];
  const outputs: ProviderOutput[] = [];
  const stopped = runPrompts({
    session: { prompt: () => new Promise(() => undefined), nextUpdate: session.nextUpdate },
    blocks: [{ type: 'text', text: 'Hello' }],
    followUp: {},
    folder: createAttachmentFolder(false),
    turn: {} as ProviderTurn,
    signal: new AbortController().signal,
    mapper: createTurnMapper('Test', false),
    tokens: createTurnTokens(false),
    requests: createRequestLog(),
    push: (pushed) => outputs.push(...pushed),
    see: async (update) => {
      seen.push(update);
    },
    background: null,
    steers: true,
    steer: () => () => undefined,
    laterWorkMs,
  });
  return { stopped, seen, outputs };
}

const reply: acp.SessionUpdate = {
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text: 'On it' },
};
const cycleStart: acp.SessionUpdate = {
  sessionUpdate: 'session_info_update',
  _meta: { sparkV2Running: true },
};
const cycleEnd: acp.SessionUpdate = {
  sessionUpdate: 'session_info_update',
  _meta: { sparkV2Idle: true },
};

describe('how a prompt loop ends', () => {
  it('reports a stop the agent gave no reason for as unreported', async () => {
    const session = agent();
    session.stop(stopMeta({ reasonReported: false, liveTools: [] }));
    await expect(run(session).stopped).resolves.toBe('unreported');
  });

  it('ends at once on a plain stop', async () => {
    const session = agent();
    session.stop(stopMeta({ reasonReported: true, liveTools: [], laterPrompts: 0 }));
    await expect(run(session).stopped).resolves.toBe('end_turn');
  });

  it('keeps the turn open for work the agent starts on a prompt it accepted mid-turn', async () => {
    const session = agent();
    const { stopped, seen } = run(session);
    session.stop(stopMeta({ reasonReported: true, liveTools: [], laterPrompts: 1 }));
    session.update(reply);
    session.update(cycleEnd);
    await expect(stopped).resolves.toBe('end_turn');
    expect(seen).toEqual([reply, cycleEnd]);
  });

  it('still reports no reason when the stop that gave none waited for later work', async () => {
    const session = agent();
    const { stopped } = run(session);
    session.stop(stopMeta({ reasonReported: false, liveTools: [], laterPrompts: 1 }));
    session.update(reply);
    session.update(cycleEnd);
    await expect(stopped).resolves.toBe('unreported');
  });

  it('does not end a quiet agent that said it is running again', async () => {
    const session = agent();
    const { stopped } = run(session, 20);
    session.stop(stopMeta({ reasonReported: true, liveTools: [], laterPrompts: 1 }));
    session.update(cycleStart);
    const early = await Promise.race([stopped, delay(120, 'still open')]);
    expect(early).toBe('still open');
    session.update(cycleEnd);
    await expect(stopped).resolves.toBe('end_turn');
  });

  it('ends after a short wait when no such work starts', async () => {
    const session = agent();
    const { stopped, outputs } = run(session, 5);
    session.stop(stopMeta({ reasonReported: false, liveTools: [], laterPrompts: 1 }));
    await expect(stopped).resolves.toBe('unreported');
    expect(outputs).not.toContainEqual(expect.objectContaining({ kind: 'step_started' }));
    expect(outputs).not.toContainEqual(expect.objectContaining({ kind: 'background_work' }));
  });
});
