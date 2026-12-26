import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamEventToAcpNotifications } from '@agentclientprotocol/claude-agent-acp/dist/sdk-to-acp.js';
import { NARRATION_BLOCK_MS } from '@agentclientprotocol/claude-agent-acp/dist/narration.js';
import {
  unstreamedRemainder,
  type StreamedBlock,
} from '@agentclientprotocol/claude-agent-acp/dist/streamed-text.js';
import { THINKING_STEP, createUpdateMapper } from './session-updates.ts';

type StreamMessage = Parameters<typeof streamEventToAcpNotifications>[0];

function field(number: number, content: Buffer) {
  return Buffer.concat([Buffer.from([number * 8 + 2, content.length]), content]);
}

function signatureOf(kind: 'narration' | 'thinking') {
  return field(2, field(1, field(8, Buffer.from(kind)))).toString('base64');
}

function adapterStream() {
  const streamedBlocks: StreamedBlock[] = [];
  const mapper = createUpdateMapper();
  const logger = { log: vi.fn(), error: vi.fn() };
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const send = (event: unknown) =>
    streamEventToAcpNotifications(
      { type: 'stream_event', parent_tool_use_id: null, event } as StreamMessage,
      'session',
      {},
      {} as never,
      logger,
      { messageId: 'm1', streamedBlocks },
    ).flatMap(({ update }) => mapper.map(update));
  send({
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'thinking', thinking: '' },
  });
  return { send, streamedBlocks, later: (ms: number) => clock.mockReturnValue(ms) };
}

const thinkingDelta = (thinking: string) => ({
  type: 'content_block_delta',
  index: 0,
  delta: { type: 'thinking_delta', thinking },
});
const signatureDelta = (kind: 'narration' | 'thinking') => ({
  type: 'content_block_delta',
  index: 0,
  delta: { type: 'signature_delta', signature: signatureOf(kind) },
});

describe('the pinned Claude adapter and thinking blocks', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends narration between tool calls as reply text', () => {
    const { send } = adapterStream();
    expect(send(thinkingDelta('I will read '))).toEqual([]);
    expect(send(thinkingDelta('the config.'))).toEqual([]);
    expect(send(signatureDelta('narration'))).toEqual([
      { kind: 'text_delta', delta: 'I will read the config.', messageId: 'm1' },
    ]);
  });

  it('sends reasoning that arrives in one burst as one thought when its block ends', () => {
    const { send } = adapterStream();
    expect(send(thinkingDelta('Compare '))).toEqual([]);
    expect(send(thinkingDelta('both.'))).toEqual([]);
    expect(send(signatureDelta('thinking'))).toEqual([
      { kind: 'step_started', name: THINKING_STEP },
      { kind: 'thought_delta', delta: 'Compare both.', messageId: 'm1' },
    ]);
    expect(send({ type: 'content_block_stop', index: 0 })).toEqual([]);
  });

  it('streams reasoning as it arrives once its block has been open too long for narration', () => {
    const { send, later } = adapterStream();
    expect(send(thinkingDelta('Compare '))).toEqual([]);
    later(NARRATION_BLOCK_MS);
    expect(send(thinkingDelta('both'))).toEqual([
      { kind: 'step_started', name: THINKING_STEP },
      { kind: 'thought_delta', delta: 'Compare both', messageId: 'm1' },
    ]);
    expect(send(thinkingDelta(' files.'))).toEqual([
      { kind: 'thought_delta', delta: ' files.', messageId: 'm1' },
    ]);
    expect(send(signatureDelta('thinking'))).toEqual([]);
  });

  it('leaves reasoning without a signature for the whole message, which carries it', () => {
    const { send, streamedBlocks } = adapterStream();
    send(thinkingDelta('Unsigned.'));
    expect(send({ type: 'content_block_stop', index: 0 })).toEqual([]);
    const whole = { id: 'm1', content: [{ type: 'thinking', thinking: 'Unsigned.' }] };
    expect(unstreamedRemainder(whole as never, streamedBlocks, 'm1')).toEqual(whole.content);
  });
});
