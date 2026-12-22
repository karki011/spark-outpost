import { describe, expect, it, vi } from 'vitest';
import { streamEventToAcpNotifications } from '@agentclientprotocol/claude-agent-acp/dist/sdk-to-acp.js';
import type { StreamedBlock } from '@agentclientprotocol/claude-agent-acp/dist/streamed-text.js';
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
  return (event: unknown) =>
    streamEventToAcpNotifications(
      { type: 'stream_event', parent_tool_use_id: null, event } as StreamMessage,
      'session',
      {},
      {} as never,
      logger,
      { messageId: 'm1', streamedBlocks },
    ).flatMap(({ update }) => mapper.map(update));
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
  it('sends narration between tool calls as reply text', () => {
    const send = adapterStream();
    expect(send(thinkingDelta('I will read '))).toEqual([]);
    expect(send(thinkingDelta('the config.'))).toEqual([]);
    expect(send(signatureDelta('narration'))).toEqual([
      { kind: 'text_delta', delta: 'I will read the config.', messageId: 'm1' },
    ]);
  });

  it('sends reasoning as one thought when its block ends', () => {
    const send = adapterStream();
    expect(send(thinkingDelta('Compare '))).toEqual([]);
    expect(send(thinkingDelta('both.'))).toEqual([]);
    expect(send(signatureDelta('thinking'))).toEqual([
      { kind: 'step_started', name: THINKING_STEP },
      { kind: 'thought_delta', delta: 'Compare both.', messageId: 'm1' },
    ]);
    expect(send({ type: 'content_block_stop', index: 0 })).toEqual([]);
  });

  it('sends reasoning without a signature when its block stops', () => {
    const send = adapterStream();
    send(thinkingDelta('Unsigned.'));
    expect(send({ type: 'content_block_stop', index: 0 })).toContainEqual({
      kind: 'thought_delta',
      delta: 'Unsigned.',
      messageId: 'm1',
    });
  });
});
