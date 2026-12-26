import { describe, expect, it } from 'vitest';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import type { ProviderOutput } from '../src/providers/provider.ts';
import { startsReply } from '../src/workflow/start-clock.ts';
import { chat, providerFor, send, store } from './acp-live-chat-support.ts';
import { methodLog } from './live-session-support.ts';

function promptMoments(outputs: readonly ProviderOutput[]) {
  const sent = outputs.flatMap((output, index) => (output.kind === 'prompt_sent' ? [index] : []));
  return { sent, firstReply: outputs.findIndex(startsReply) };
}

describe('ACP provider saying when the prompt went to the agent', { timeout: 30_000 }, () => {
  it('says so once per turn, by the agent name, before the first agent output', async () => {
    const log = methodLog(store);
    const target = chat(providerFor(agentDefinitions.claude, log.file));

    const first = await send(target, { prompt: 'one' });
    const cold = promptMoments(first.outputs);
    expect(cold.sent).toHaveLength(1);
    expect(first.outputs[cold.sent[0]!]).toEqual({ kind: 'prompt_sent', agent: 'Fake' });
    expect(cold.firstReply).toBeGreaterThan(cold.sent[0]!);
    expect(first.outputs.findIndex((output) => output.kind === 'session')).toBeLessThan(
      cold.sent[0]!,
    );

    const second = await send(target, { prompt: 'two' });
    const live = promptMoments(second.outputs);
    expect(second.outputs.find((output) => output.kind === 'session')).toMatchObject({
      live: true,
    });
    expect(live.sent).toHaveLength(1);
    expect(live.firstReply).toBeGreaterThan(live.sent[0]!);
    expect(log.methods().filter((method) => method === 'session/prompt')).toHaveLength(2);
  });
});
