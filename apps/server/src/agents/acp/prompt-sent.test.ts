import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import type { ProtocolObserver } from '../../providers/provider.ts';
import { createStartClock } from '../../workflow/start-clock.ts';
import { createPromptSent, FIRST_SDK_MESSAGE, FIRST_USAGE_UPDATE } from './prompt-sent.ts';
import { SDK_MESSAGE_METHOD } from './request-usage.ts';

const usage = { sessionUpdate: 'usage_update', used: 10, size: 100 } as SessionUpdate;
const chunk = {
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text: 'Hi' },
} as SessionUpdate;
const sdkMessage = { jsonrpc: '2.0', method: SDK_MESSAGE_METHOD, params: {} };

function marks() {
  const phases: string[] = [];
  return { phases, clock: { mark: (phase: string) => void phases.push(phase) } };
}

describe('the prompt-sent moment of an ACP turn', () => {
  it('reports the agent by name once, however many prompts the turn sends', () => {
    const prompted = createPromptSent('My agent', undefined);
    expect(prompted.sent()).toEqual([{ kind: 'prompt_sent', agent: 'My agent' }]);
    expect(prompted.sent()).toEqual([]);
  });

  it('marks the first usage update and the first SDK message only after the prompt went out', async () => {
    const { phases, clock } = marks();
    const prompted = createPromptSent('Claude', clock);
    const seen: SessionUpdate[] = [];
    const see = prompted.seeing(async (update) => void seen.push(update));
    const audit = prompted.watching(undefined);
    await see(usage);
    audit.message('from_agent', sdkMessage);
    expect(phases).toEqual([]);
    prompted.sent();
    await see(chunk);
    await see(usage);
    await see(usage);
    audit.message('from_agent', { jsonrpc: '2.0', method: 'session/update' });
    audit.message('from_agent', sdkMessage);
    audit.message('from_agent', sdkMessage);
    expect(phases).toEqual([FIRST_USAGE_UPDATE, FIRST_SDK_MESSAGE]);
    expect(seen).toEqual([usage, chunk, usage, usage]);
  });

  it('adds both marks to the turn start line and drops them after the first output', async () => {
    const times = [0, 100, 400, 900, 1_000];
    let index = 0;
    const clock = createStartClock(() => times[Math.min(index++, times.length - 1)]!);
    const prompted = createPromptSent('Claude', clock);
    const see = prompted.seeing(async () => undefined);
    clock.mark('prompt built');
    prompted.sent();
    await see(usage);
    prompted.watching(undefined).message('from_agent', sdkMessage);
    expect(clock.firstOutput()).toBe(
      'prompt built 100 ms, first usage update 300 ms, first sdk message 500 ms, first output 100 ms; total 1000 ms',
    );
    const late = createStartClock(() => 0);
    const after = createPromptSent('Claude', late);
    after.sent();
    late.firstOutput();
    await after.seeing(async () => undefined)(usage);
    expect(late.firstOutput()).toBeNull();
  });

  it('passes every protocol message and stderr on to the audit observer', () => {
    const got: unknown[] = [];
    const observer: ProtocolObserver = {
      message: (direction, message, marked) => void got.push([direction, message, marked]),
      stderr: (text) => void got.push(text),
    };
    const audit = createPromptSent('Claude', undefined).watching(observer);
    audit.message('to_agent', sdkMessage, { unreviewed: true });
    audit.stderr('warn');
    expect(got).toEqual([['to_agent', sdkMessage, { unreviewed: true }], 'warn']);
  });
});
